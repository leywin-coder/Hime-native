#ifndef TERMINALWIDGET_H
#define TERMINALWIDGET_H

#include <QPlainTextEdit>
#include <QSocketNotifier>
#include <pty.h>
#include <unistd.h>
#include <termios.h>

class TerminalWidget : public QPlainTextEdit {
    Q_OBJECT

public:
    explicit TerminalWidget(QWidget *parent = nullptr);
    ~TerminalWidget();

protected:
    void keyPressEvent(QKeyEvent *e) override;
    void resizeEvent(QResizeEvent *e) override;

private slots:
    void onPtyDataAvailable();

private:
    int m_masterFd;
    pid_t m_pid;
    QSocketNotifier *m_notifier;

    void parseAndAppend(const QByteArray &data);
    void setupPty();
    void updatePtySize();
};

#endif // TERMINALWIDGET_H
