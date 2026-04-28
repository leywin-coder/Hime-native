#include "TitleBarWidget.h"
#include <QHBoxLayout>
#include <QSpacerItem>

TitleBarWidget::TitleBarWidget(QWidget *parent)
    : QWidget(parent)
{
    setObjectName("HeaderPanel");
    setFixedHeight(40);
    setupUI();
}

void TitleBarWidget::setupUI()
{
    QHBoxLayout *layout = new QHBoxLayout(this);
    layout->setContentsMargins(10, 0, 10, 0);
    layout->setSpacing(12);

    // 1. Hamburger Menu
    m_hamburgerMenu = new QPushButton("☰", this);
    m_hamburgerMenu->setObjectName("HamburgerButton");
    m_hamburgerMenu->setFixedSize(30, 30);
    layout->addWidget(m_hamburgerMenu);

    // 2. Project Widget
    m_projectNameLabel = new QLabel("Hime Native", this);
    m_projectNameLabel->setObjectName("HeaderLabel");
    layout->addWidget(m_projectNameLabel);

    layout->addSpacerItem(new QSpacerItem(20, 20, QSizePolicy::Fixed, QSizePolicy::Minimum));

    // 3. VCS Widget
    m_vcsWidget = new QPushButton("main", this);
    m_vcsWidget->setObjectName("VcsButton");
    layout->addWidget(m_vcsWidget);

    layout->addSpacerItem(new QSpacerItem(40, 20, QSizePolicy::Expanding, QSizePolicy::Minimum));

    // 4. Run/Debug Widget
    m_runConfigSelector = new QComboBox(this);
    m_runConfigSelector->addItem("HimeNative");
    m_runConfigSelector->setMinimumWidth(150);
    layout->addWidget(m_runConfigSelector);

    m_runButton = new QPushButton("▶", this);
    m_runButton->setObjectName("RunButton");
    m_runButton->setFixedSize(30, 30);
    layout->addWidget(m_runButton);

    m_debugButton = new QPushButton("🪲", this);
    m_debugButton->setObjectName("DebugButton");
    m_debugButton->setFixedSize(30, 30);
    layout->addWidget(m_debugButton);

    layout->addSpacerItem(new QSpacerItem(40, 20, QSizePolicy::Expanding, QSizePolicy::Minimum));

    // 5. Search Button
    m_searchButton = new QPushButton("🔍", this);
    m_searchButton->setObjectName("SearchButton");
    m_searchButton->setFixedSize(30, 30);
    layout->addWidget(m_searchButton);

    // 6. Theme Toggle Button
    m_themeButton = new QPushButton("🌙", this);
    m_themeButton->setObjectName("ThemeButton");
    m_themeButton->setFixedSize(30, 30);
    layout->addWidget(m_themeButton);
}

void TitleBarWidget::setProjectName(const QString &name)
{
    m_projectNameLabel->setText(name);
}

void TitleBarWidget::setBranchName(const QString &branch)
{
    m_vcsWidget->setText(branch);
}
