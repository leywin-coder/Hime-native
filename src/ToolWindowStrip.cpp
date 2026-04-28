#include "ToolWindowStrip.h"

ToolWindowStrip::ToolWindowStrip(const QString &title, QWidget *parent)
    : QToolBar(title, parent)
{
    setObjectName("ToolStrip");
    setMovable(false);
    setFloatable(false);
    setOrientation(Qt::Vertical);
    setIconSize(QSize(24, 24));
    
    m_buttonGroup = new QButtonGroup(this);
    m_buttonGroup->setExclusive(true);
}

void ToolWindowStrip::addButton(const QString &text, const QString &icon, bool checked)
{
    QToolButton *btn = new QToolButton(this);
    btn->setObjectName("ToolStripButton");
    btn->setText(text.left(1)); // Use first letter as placeholder
    btn->setCheckable(true);
    btn->setChecked(checked);
    btn->setToolTip(text);
    btn->setFixedSize(40, 40);
    
    m_buttonGroup->addButton(btn);
    addWidget(btn);
    
    connect(btn, &QToolButton::clicked, this, [this, text](){
        emit buttonClicked(text);
    });
}
