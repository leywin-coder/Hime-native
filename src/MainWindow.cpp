#include "MainWindow.h"
#include "ThemeManager.h"
#include "CommandPalette.h"
#include <QApplication>
#include <QDockWidget>
#include <QVBoxLayout>
#include <QFile>
#include <QTextStream>
#include <QDir>
#include <QHeaderView>
#include <QMenuBar>
#include <QFileDialog>
#include <QShortcut>
#include <QMessageBox>

MainWindow::MainWindow(QWidget *parent)
    : QMainWindow(parent)
{
    setWindowTitle("Hime Native");
    
    // Initialize Logic
    m_gitLogic = new GitLogic(this);
    m_statusBarLogic = new StatusBarLogic(this);
    m_statusBarLogic->setGitLogic(m_gitLogic);

    connect(m_gitLogic, &GitLogic::branchChanged, this, [this](const QString &branch){
        if (m_header) m_header->setBranchName(branch.isEmpty() ? "No Git" : branch);
    });

    currentTheme = ThemeManager::getDarkTheme();
    
    setupUI();
}

MainWindow::~MainWindow()
{
}

void MainWindow::setupUI()
{
    // Order matters for layout
    setupMenuBar();
    setupHeader();
    setupStatusBar();
    setupToolStrips();
    setupEditorArea();
    setupSidebar();
    setupBottomPanel();
}

void MainWindow::setupHeader()
{
    m_header = new TitleBarWidget(this);
    setMenuWidget(m_header);
    
    connect(m_header->m_themeButton, &QPushButton::clicked, this, &MainWindow::toggleTheme);
}

void MainWindow::setupMenuBar()
{
    // Standard menu bar hidden by default in modern WebStorm, but we'll keep it for now
    // and can toggle it via the hamburger menu later.
    QMenu *fileMenu = menuBar()->addMenu("&File");
    
    QAction *openFolderAction = fileMenu->addAction("Open &Folder...");
    openFolderAction->setShortcut(QKeySequence::Open);
    connect(openFolderAction, &QAction::triggered, this, &MainWindow::openFolder);
    
    fileMenu->addSeparator();
    QAction *exitAction = fileMenu->addAction("E&xit");
    connect(exitAction, &QAction::triggered, qApp, &QApplication::quit);

    QMenu *navigateMenu = menuBar()->addMenu("&Navigate");
    
    QAction *paletteAction = navigateMenu->addAction("Command Palette...");
    paletteAction->setShortcut(QKeySequence("Ctrl+Shift+A")); // WebStorm style
    connect(paletteAction, &QAction::triggered, this, &MainWindow::showCommandPalette);

    QAction *searchAction = navigateMenu->addAction("Global Search...");
    searchAction->setShortcut(QKeySequence("Ctrl+Shift+F")); // WebStorm style
    connect(searchAction, &QAction::triggered, this, &MainWindow::showGlobalSearch);

    QMenu *viewMenu = menuBar()->addMenu("&View");
    QAction *toggleThemeAction = viewMenu->addAction("Toggle Dark/Light Theme");
    connect(toggleThemeAction, &QAction::triggered, this, &MainWindow::toggleTheme);
}

void MainWindow::setupToolStrips()
{
    m_leftStrip = new ToolWindowStrip("Left Strip", this);
    m_leftStrip->setObjectName("LeftStrip");
    m_leftStrip->addButton("Project", "folder", true);
    m_leftStrip->addButton("Structure", "list");
    
    connect(m_leftStrip, &ToolWindowStrip::buttonClicked, this, [this](const QString &text){
        if (text == "Project") toggleSidebar();
    });

    addToolBar(Qt::LeftToolBarArea, m_leftStrip);

    m_rightStrip = new ToolWindowStrip("Right Strip", this);
    m_rightStrip->setObjectName("RightStrip");
    m_rightStrip->addButton("Database", "database");
    m_rightStrip->addButton("Git", "git");

    addToolBar(Qt::RightToolBarArea, m_rightStrip);
}

void MainWindow::setupStatusBar()
{
    QStatusBar *bar = statusBar();

    m_statusPosLabel = new QLabel("Ln 1, Col 1", this);
    m_statusBranchLabel = new QLabel("Git: None", this);
    m_statusEncodingLabel = new QLabel("UTF-8", this);

    // Terminal toggle button in status bar
    QPushButton *terminalBtn = new QPushButton("Console", this);
    terminalBtn->setFlat(true);
    terminalBtn->setCheckable(true);
    terminalBtn->setChecked(true);
    connect(terminalBtn, &QPushButton::clicked, this, &MainWindow::toggleBottomPanel);
    
    bar->addPermanentWidget(terminalBtn);
    bar->addPermanentWidget(m_statusBranchLabel);
    bar->addPermanentWidget(m_statusPosLabel);
    bar->addPermanentWidget(m_statusEncodingLabel);

    connect(m_statusBarLogic, &StatusBarLogic::positionChanged, m_statusPosLabel, &QLabel::setText);
    connect(m_statusBarLogic, &StatusBarLogic::branchChanged, m_statusBranchLabel, &QLabel::setText);
}

void MainWindow::toggleSidebar()
{
    if (m_sidebarDock) {
        m_sidebarDock->setVisible(!m_sidebarDock->isVisible());
    }
}

void MainWindow::toggleBottomPanel()
{
    if (m_bottomDock) {
        m_bottomDock->setVisible(!m_bottomDock->isVisible());
    }
}

void MainWindow::toggleTheme()
{
    isDark = !isDark;
    currentTheme = isDark ? ThemeManager::getDarkTheme() : ThemeManager::getLightTheme();
    
    qApp->setStyleSheet(ThemeManager::getStyleSheet(currentTheme));
    
    if (m_header && m_header->m_themeButton) {
        m_header->m_themeButton->setText(isDark ? "🌙" : "☀️");
    }
    
    for (int i = 0; i < editorTabs->count(); ++i) {
        CodeEditor *editor = qobject_cast<CodeEditor*>(editorTabs->widget(i));
        if (editor) {
            editor->setTheme(currentTheme);
        }
    }
}

void MainWindow::openFolder()
{
    QString dir = QFileDialog::getExistingDirectory(this, "Open Directory", QDir::homePath());
    if (!dir.isEmpty()) {
        openProject(dir);
    }
}

void MainWindow::openProject(const QString &path)
{
    fileSystemModel->setRootPath(path);
    fileTree->setRootIndex(fileSystemModel->index(path));
    setWindowTitle("Hime Native - " + path);
    
    m_gitLogic->refresh(path);
    m_statusBarLogic->setWorkspacePath(path);
    m_header->setProjectName(QFileInfo(path).fileName());

    updateRecentProjects(path);

    // Clean up old LSPs
    for (auto client : lspClients) {
        delete client;
    }
    lspClients.clear();
}

void MainWindow::updateRecentProjects(const QString &path)
{
    QSettings settings("Hime", "HimeNative");
    QStringList recent = settings.value("recentProjects").toStringList();
    
    recent.removeAll(path);
    recent.prepend(path);
    while (recent.size() > 5) {
        recent.removeLast();
    }
    
    settings.setValue("recentProjects", recent);
}

QStringList MainWindow::getRecentProjects() const
{
    QSettings settings("Hime", "HimeNative");
    return settings.value("recentProjects").toStringList();
}

void MainWindow::setupBottomPanel()
{
    m_bottomDock = new QDockWidget("Console", this);
    m_bottomDock->setAllowedAreas(Qt::BottomDockWidgetArea);
    
    m_bottomPanel = new BottomPanel(m_bottomDock);
    m_bottomDock->setWidget(m_bottomPanel);
    addDockWidget(Qt::BottomDockWidgetArea, m_bottomDock);
}

void MainWindow::showCommandPalette()
{
    CommandPalette *palette = new CommandPalette(this);
    palette->setPlaceholder("Search files or recent projects...");
    
    QStringList recent = getRecentProjects();
    palette->setItems(recent);

    connect(palette, &CommandPalette::itemSelected, this, [this](const QString &item){
        if (QFileInfo(item).isDir()) {
            openProject(item);
        }
    });

    palette->move(rect().center().x() - palette->width()/2, 100);
    palette->show();
}

void MainWindow::showGlobalSearch()
{
    CommandPalette *palette = new CommandPalette(this);
    palette->setPlaceholder("Global Search (ripgrep)...");
    palette->setMode("search");

    connect(palette, &CommandPalette::textChanged, this, [this, palette](const QString &text){
        if (text.length() < 3) return;
        
        QString root = fileSystemModel->rootPath();
        if (root.isEmpty()) return;

        QProcess *rg = new QProcess(this);
        rg->start("rg", QStringList() << "--vimgrep" << "--max-count=20" << text << root);
        connect(rg, &QProcess::finished, [rg, palette](){
            QString output = rg->readAllStandardOutput();
            QStringList lines = output.split("\n", Qt::SkipEmptyParts);
            palette->setItems(lines);
            rg->deleteLater();
        });
    });

    connect(palette, &CommandPalette::itemSelected, this, [this](const QString &item){
        QStringList parts = item.split(":");
        if (parts.size() >= 3) {
            QString filePath = parts[0];
            QModelIndex index = fileSystemModel->index(filePath);
            if (index.isValid()) {
                onFileDoubleClicked(index);
            } else {
                QString fullPath = fileSystemModel->rootPath() + "/" + filePath;
                QModelIndex idx2 = fileSystemModel->index(fullPath);
                if (idx2.isValid()) {
                    onFileDoubleClicked(idx2);
                }
            }
        }
    });

    palette->move(rect().center().x() - palette->width()/2, 100);
    palette->show();
}

LspClient* MainWindow::getLspForLanguage(const QString &lang)
{
    if (lspClients.contains(lang)) return lspClients[lang];

    QString server;
    if (lang == "cpp") server = "clangd";
    else if (lang == "javascript" || lang == "typescript") server = "typescript-language-server --stdio";
    else if (lang == "python") server = "pyright-langserver --stdio";
    else return nullptr;

    LspClient *client = new LspClient(server, fileSystemModel->rootPath(), this);
    client->initialize();
    lspClients[lang] = client;
    return client;
}

void MainWindow::setupSidebar()
{
    m_sidebarDock = new QDockWidget("Explorer", this);
    m_sidebarDock->setAllowedAreas(Qt::LeftDockWidgetArea | Qt::RightDockWidgetArea);

    fileSystemModel = new QFileSystemModel(this);
    fileSystemModel->setRootPath(QDir::currentPath());

    fileTree = new QTreeView(m_sidebarDock);
    fileTree->setModel(fileSystemModel);
    fileTree->setRootIndex(fileSystemModel->index(QDir::currentPath()));
    
    for (int i = 1; i < fileSystemModel->columnCount(); ++i) {
        fileTree->hideColumn(i);
    }
    fileTree->setHeaderHidden(true);

    connect(fileTree, &QTreeView::doubleClicked, this, &MainWindow::onFileDoubleClicked);

    m_sidebarDock->setWidget(fileTree);
    addDockWidget(Qt::LeftDockWidgetArea, m_sidebarDock);
}

void MainWindow::setupEditorArea()
{
    editorTabs = new QTabWidget(this);
    editorTabs->setTabsClosable(true);
    editorTabs->setMovable(true);
    editorTabs->setDocumentMode(true);
    editorTabs->setUsesScrollButtons(true);
    
    connect(editorTabs, &QTabWidget::tabCloseRequested, this, [this](int index){
        editorTabs->removeTab(index);
    });

    connect(editorTabs, &QTabWidget::currentChanged, this, [this](int index){
        if (index >= 0) {
            CodeEditor *editor = qobject_cast<CodeEditor*>(editorTabs->widget(index));
            m_statusBarLogic->setEditor(editor);
        }
    });

    setCentralWidget(editorTabs);
    
    CodeEditor *welcomeEdit = new CodeEditor(editorTabs);
    welcomeEdit->setPlainText("// Welcome to Hime Native\n// Built entirely with C++ & Qt6 for maximum performance.\n// Web Storm UI structure implemented.");
    welcomeEdit->setTheme(currentTheme);
    new Highlighter(welcomeEdit->document());
    editorTabs->addTab(welcomeEdit, "Welcome");
    
    m_statusBarLogic->setEditor(welcomeEdit);
}

QString MainWindow::getLanguageId(const QString &fileName)
{
    if (fileName.endsWith(".cpp") || fileName.endsWith(".h")) return "cpp";
    if (fileName.endsWith(".js")) return "javascript";
    if (fileName.endsWith(".ts")) return "typescript";
    if (fileName.endsWith(".html")) return "html";
    if (fileName.endsWith(".css")) return "css";
    return "plaintext";
}

void MainWindow::onFileDoubleClicked(const QModelIndex &index)
{
    if (fileSystemModel->isDir(index)) return;

    QString filePath = fileSystemModel->filePath(index);
    QString fileName = fileSystemModel->fileName(index);

    for (int i = 0; i < editorTabs->count(); ++i) {
        if (editorTabs->tabText(i) == fileName) {
            editorTabs->setCurrentIndex(i);
            return;
        }
    }

    QFile file(filePath);
    if (file.open(QFile::ReadOnly | QFile::Text)) {
        QTextStream in(&file);
        QString content = in.readAll();
        
        CodeEditor *editor = new CodeEditor(editorTabs);
        editor->setPlainText(content);
        editor->setTheme(currentTheme);
        
        new Highlighter(editor->document());

        QString lang = getLanguageId(fileName);
        LspClient *lsp = getLspForLanguage(lang);
        if (lsp) {
            lsp->didOpen("file://" + filePath, lang, content);
            connect(editor, &CodeEditor::textChanged, this, [this, lsp, filePath, editor](){
                lsp->didChange("file://" + filePath, editor->toPlainText());
            });
        }
        
        int tabIndex = editorTabs->addTab(editor, fileName);
        editorTabs->setCurrentIndex(tabIndex);
    }
}
