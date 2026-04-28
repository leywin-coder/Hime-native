#ifndef MAINWINDOW_H
#define MAINWINDOW_H

#include <QMainWindow>
#include <QFileSystemModel>
#include <QTreeView>
#include <QTabWidget>
#include <QStatusBar>
#include <QLabel>
#include <QSettings>
#include <QStringList>

#include "CodeEditor.h"
#include "Highlighter.h"
#include "LspClient.h"
#include "TitleBarWidget.h"
#include "ToolWindowStrip.h"
#include "BottomPanel.h"
#include "GitLogic.h"
#include "StatusBarLogic.h"

class MainWindow : public QMainWindow
{
    Q_OBJECT

public:
    MainWindow(QWidget *parent = nullptr);
    ~MainWindow();

private slots:
    void onFileDoubleClicked(const QModelIndex &index);

private:
    void setupUI();
    void setupHeader();
    void setupToolStrips();
    void setupSidebar();
    void setupEditorArea();
    void setupBottomPanel();
    void setupStatusBar();
    void setupMenuBar();
    LspClient* getLspForLanguage(const QString &lang);
    QString getLanguageId(const QString &fileName);

private slots:
    void openFolder();
    void openProject(const QString &path);
    void showCommandPalette();
    void showGlobalSearch();
    void toggleTheme();
    void toggleSidebar();
    void toggleBottomPanel();

private:
    void updateRecentProjects(const QString &path);
    QStringList getRecentProjects() const;

    TitleBarWidget *m_header;
    ToolWindowStrip *m_leftStrip;
    ToolWindowStrip *m_rightStrip;
    BottomPanel *m_bottomPanel;
    StatusBarLogic *m_statusBarLogic;
    GitLogic *m_gitLogic;

    QDockWidget *m_sidebarDock;
    QDockWidget *m_bottomDock;

    QLabel *m_statusPosLabel;
    QLabel *m_statusBranchLabel;
    QLabel *m_statusEncodingLabel;

    QFileSystemModel *fileSystemModel;
    QTreeView *fileTree;
    QTabWidget *editorTabs;
    QMap<QString, LspClient*> lspClients;
    bool isDark = true;
    Theme currentTheme;
};

#endif // MAINWINDOW_H
