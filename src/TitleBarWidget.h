#ifndef TITLEBARWIDGET_H
#define TITLEBARWIDGET_H

#include <QWidget>
#include <QHBoxLayout>
#include <QPushButton>
#include <QLabel>
#include <QComboBox>

class TitleBarWidget : public QWidget
{
    Q_OBJECT
public:
    explicit TitleBarWidget(QWidget *parent = nullptr);

    void setProjectName(const QString &name);
    void setBranchName(const QString &branch);

private:
    void setupUI();

    QPushButton *m_hamburgerMenu;
    QLabel *m_projectNameLabel;
    QPushButton *m_vcsWidget;
    QComboBox *m_runConfigSelector;
    QPushButton *m_runButton;
    QPushButton *m_debugButton;
    QPushButton *m_searchButton;
    QPushButton *m_themeButton;
};

#endif // TITLEBARWIDGET_H
