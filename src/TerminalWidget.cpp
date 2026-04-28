#include "TerminalWidget.h"
#include <QKeyEvent>
#include <QScrollBar>
#include <QRegularExpression>
#include <QDebug>
#include <fcntl.h>
#include <sys/ioctl.h>

TerminalWidget::TerminalWidget(QWidget *parent)
    : QPlainTextEdit(parent), m_masterFd(-1), m_pid(-1), m_notifier(nullptr)
{
    setObjectName("TerminalConsole");
    setLineWrapMode(QPlainTextEdit::NoWrap);
    
    // Set Font
    QFont font("JetBrains Mono", 10);
    if (!font.exactMatch()) font = QFont("Monospace", 10);
    setFont(font);

    // Initial Background
    QPalette p = palette();
    p.setColor(QPalette::Base, QColor("#1E1F22"));
    p.setColor(QPalette::Text, QColor("#DFE1E5"));
    setPalette(p);

    setupPty();
}

TerminalWidget::~TerminalWidget()
{
    if (m_masterFd != -1) ::close(m_masterFd);
}

void TerminalWidget::setupPty()
{
    struct winsize ws;
    ws.ws_col = 80;
    ws.ws_row = 24;

    m_pid = forkpty(&m_masterFd, nullptr, nullptr, &ws);

    if (m_pid == 0) {
        // In Child process: Start shell
        setenv("TERM", "xterm-256color", 1);
        execl("/bin/bash", "/bin/bash", "-i", nullptr);
        _exit(1);
    } else if (m_pid > 0) {
        // In Parent process: Watch the master FD
        fcntl(m_masterFd, F_SETFL, O_NONBLOCK);
        m_notifier = new QSocketNotifier(m_masterFd, QSocketNotifier::Read, this);
        connect(m_notifier, &QSocketNotifier::activated, this, &TerminalWidget::onPtyDataAvailable);
    }
}

void TerminalWidget::onPtyDataAvailable()
{
    char buffer[4096];
    ssize_t bytesRead = read(m_masterFd, buffer, sizeof(buffer));
    
    if (bytesRead > 0) {
        parseAndAppend(QByteArray(buffer, bytesRead));
    }
}

void TerminalWidget::parseAndAppend(const QByteArray &data)
{
    QString text = QString::fromLocal8Bit(data);
    
    // THE ABSOLUTE FIX for Gibberish: Strip ANSI codes
    text.remove(QRegularExpression("\x1B\\[[0-9;]*[a-zA-Z]"));
    text.remove(QRegularExpression("\x1B\\][0-9;]*\x07"));
    
    // Move to end and insert
    moveCursor(QTextCursor::End);
    insertPlainText(text);
    verticalScrollBar()->setValue(verticalScrollBar()->maximum());
}

void TerminalWidget::keyPressEvent(QKeyEvent *e)
{
    if (m_masterFd == -1) return;

    QByteArray data;
    if (e->key() == Qt::Key_Return || e->key() == Qt::Key_Enter) {
        data = "\r";
    } else if (e->key() == Qt::Key_Backspace) {
        data = "\x7f";
    } else if (e->key() == Qt::Key_Tab) {
        data = "\t";
    } else if (e->key() == Qt::Key_Up) {
        data = "\x1b[A";
    } else if (e->key() == Qt::Key_Down) {
        data = "\x1b[B";
    } else if (e->key() == Qt::Key_Right) {
        data = "\x1b[C";
    } else if (e->key() == Qt::Key_Left) {
        data = "\x1b[D";
    } else {
        data = e->text().toLocal8Bit();
    }

    if (!data.isEmpty()) {
        write(m_masterFd, data.data(), data.size());
    }
}

void TerminalWidget::resizeEvent(QResizeEvent *e)
{
    QPlainTextEdit::resizeEvent(e);
    updatePtySize();
}

void TerminalWidget::updatePtySize()
{
    if (m_masterFd == -1) return;

    struct winsize ws;
    ws.ws_col = width() / fontMetrics().horizontalAdvance('W');
    ws.ws_row = height() / fontMetrics().height();
    
    if (ws.ws_col > 0 && ws.ws_row > 0) {
        ioctl(m_masterFd, TIOCSWINSZ, &ws);
    }
}
