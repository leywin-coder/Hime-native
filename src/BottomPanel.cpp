#include "BottomPanel.h"
#include "TerminalWidget.h"
#include <QTabBar>
#include <QVBoxLayout>
#include <QHBoxLayout>
#include <QLabel>

BottomPanel::BottomPanel(QWidget *parent)
    : QWidget(parent)
{
    // Nuclear Style: Ensure solid background
    setObjectName("BottomPanel");
    
    QVBoxLayout *layout = new QVBoxLayout(this);
    layout->setContentsMargins(0, 0, 0, 0);
    layout->setSpacing(0);

    m_tabs = new QTabWidget(this);
    m_tabs->setTabPosition(QTabWidget::South);
    m_tabs->setDocumentMode(true);
    
    m_tabs->addTab(createTerminalTab(), "Terminal");
    m_tabs->addTab(createDebuggerTab(), "Debug");
    m_tabs->addTab(createProblemsTab(), "Problems");
    
    layout->addWidget(m_tabs);
}

QWidget* BottomPanel::createTerminalTab()
{
    QWidget *terminal = new QWidget();
    terminal->setObjectName("TerminalContainer");
    QVBoxLayout *layout = new QVBoxLayout(terminal);
    layout->setContentsMargins(0, 0, 0, 0);
    
    TerminalWidget *console = new TerminalWidget();
    
    layout->addWidget(console);
    return terminal;
}

QWidget* BottomPanel::createDebuggerTab()
{
    QWidget *debugger = new QWidget();
    debugger->setObjectName("DebuggerContainer");
    QVBoxLayout *layout = new QVBoxLayout(debugger);
    layout->setContentsMargins(20, 20, 20, 20);
    
    QLabel *placeholder = new QLabel("Debugger is ready. Attach a process to begin.");
    placeholder->setObjectName("BottomPanelLabel");
    placeholder->setAlignment(Qt::AlignCenter);
    
    layout->addWidget(placeholder);
    return debugger;
}

QWidget* BottomPanel::createProblemsTab()
{
    QWidget *problems = new QWidget();
    problems->setObjectName("ProblemsContainer");
    QVBoxLayout *layout = new QVBoxLayout(problems);
    layout->setContentsMargins(20, 20, 20, 20);
    
    QLabel *placeholder = new QLabel("No problems found in the project.");
    placeholder->setObjectName("BottomPanelLabel");
    placeholder->setAlignment(Qt::AlignCenter);
    
    layout->addWidget(placeholder);
    return problems;
}
