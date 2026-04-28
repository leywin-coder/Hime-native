#ifndef BOTTOMPANEL_H
#define BOTTOMPANEL_H

#include <QWidget>
#include <QTabWidget>
#include <QVBoxLayout>
#include <QTextEdit>
#include <QLabel>
#include <QPushButton>
#include <QHBoxLayout>

class BottomPanel : public QWidget
{
    Q_OBJECT

public:
    explicit BottomPanel(QWidget *parent = nullptr);

private:
    QTabWidget *m_tabs;
    
    QWidget* createTerminalTab();
    QWidget* createDebuggerTab();
    QWidget* createProblemsTab();
    
    void applyWebStormStyle();
};

#endif // BOTTOMPANEL_H
