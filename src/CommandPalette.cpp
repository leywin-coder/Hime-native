#include "CommandPalette.h"
#include <QKeyEvent>
#include <QGraphicsDropShadowEffect>

CommandPalette::CommandPalette(QWidget *parent)
    : QDialog(parent, Qt::FramelessWindowHint | Qt::Popup)
{
    setMinimumWidth(600);
    setMaximumHeight(400);

    QVBoxLayout *layout = new QVBoxLayout(this);
    layout->setContentsMargins(0, 0, 0, 0);
    layout->setSpacing(0);

    m_lineEdit = new QLineEdit(this);
    m_lineEdit->setPlaceholderText("Search...");
    m_lineEdit->setStyleSheet(
        "QLineEdit {"
        "  background: #2B2D30;"
        "  color: #DFE1E5;"
        "  border: 1px solid #4E5157;"
        "  border-radius: 4px;"
        "  padding: 10px;"
        "  font-size: 14px;"
        "}"
    );

    m_listWidget = new QListWidget(this);
    m_listWidget->setStyleSheet(
        "QListWidget {"
        "  background: #2B2D30;"
        "  color: #DFE1E5;"
        "  border: 1px solid #4E5157;"
        "  border-top: none;"
        "  outline: none;"
        "  padding: 5px;"
        "}"
        "QListWidget::item {"
        "  padding: 8px;"
        "  border-radius: 4px;"
        "}"
        "QListWidget::item:selected {"
        "  background: #3574F0;"
        "  color: white;"
        "}"
    );

    layout->addWidget(m_lineEdit);
    layout->addWidget(m_listWidget);

    connect(m_lineEdit, &QLineEdit::textChanged, this, &CommandPalette::textChanged);
    connect(m_listWidget, &QListWidget::itemActivated, [this](QListWidgetItem *item){
        emit itemSelected(item->text());
        accept();
    });

    // Drop shadow
    QGraphicsDropShadowEffect *shadow = new QGraphicsDropShadowEffect(this);
    shadow->setBlurRadius(15);
    shadow->setOffset(0, 5);
    shadow->setColor(QColor(0, 0, 0, 150));
    setGraphicsEffect(shadow);
}

void CommandPalette::setPlaceholder(const QString &text)
{
    m_lineEdit->setPlaceholderText(text);
}

void CommandPalette::setItems(const QStringList &items)
{
    m_listWidget->clear();
    m_listWidget->addItems(items);
    if (m_listWidget->count() > 0) {
        m_listWidget->setCurrentRow(0);
    }
}

void CommandPalette::setMode(const QString &mode)
{
    m_mode = mode;
}

void CommandPalette::keyPressEvent(QKeyEvent *event)
{
    if (event->key() == Qt::Key_Escape) {
        reject();
    } else if (event->key() == Qt::Key_Up) {
        int row = m_listWidget->currentRow();
        if (row > 0) m_listWidget->setCurrentRow(row - 1);
    } else if (event->key() == Qt::Key_Down) {
        int row = m_listWidget->currentRow();
        if (row < m_listWidget->count() - 1) m_listWidget->setCurrentRow(row + 1);
    } else if (event->key() == Qt::Key_Enter || event->key() == Qt::Key_Return) {
        if (m_listWidget->currentItem()) {
            emit itemSelected(m_listWidget->currentItem()->text());
            accept();
        }
    } else {
        QDialog::keyPressEvent(event);
    }
}
