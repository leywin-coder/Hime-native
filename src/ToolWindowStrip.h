#ifndef TOOLWINDOWSTRIP_H
#define TOOLWINDOWSTRIP_H

#include <QToolBar>
#include <QToolButton>
#include <QButtonGroup>

class ToolWindowStrip : public QToolBar
{
    Q_OBJECT
public:
    explicit ToolWindowStrip(const QString &title, QWidget *parent = nullptr);

    void addButton(const QString &text, const QString &icon, bool checked = false);

signals:
    void buttonClicked(const QString &text);

private:
    QVBoxLayout *m_layout;
    QButtonGroup *m_buttonGroup;
};

#endif // TOOLWINDOWSTRIP_H
