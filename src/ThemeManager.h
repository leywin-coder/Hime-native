#ifndef THEMEMANAGER_H
#define THEMEMANAGER_H

#include <QString>
#include <QColor>

struct Theme {
    QString name;
    QString windowBg;
    QString secondaryBg;
    QString headerBg;
    QString toolStripBg;
    QString borderColor;
    QString textColor;
    QString disabledTextColor;
    QString accentColor;
    QString editorBg;
    QString editorFg;
    QString editorLineHighlight;
    QString gutterBg;
    QString sidebarHover;
    QString tabInactive;
    QString tabSelected;
    QString selectionBg;
    QString gitAdded;
    QString gitModified;
    QString gitDeleted;
    QString buttonBg;
    QString inputBg;
};

class ThemeManager {
public:
    static Theme getDarkTheme() {
        return {
            "Darcula",
            "#1E1F22", // windowBg
            "#1E1F22", // secondaryBg
            "#2B2D30", // headerBg
            "#1E1F22", // toolStripBg
            "#393B40", // borderColor
            "#DFE1E5", // textColor
            "#6F737A", // disabledTextColor
            "#3574F0", // accentColor
            "#2B2D30", // editorBg
            "#BCBEC4", // editorFg
            "#323438", // editorLineHighlight
            "#2B2D30", // gutterBg
            "#2E3135", // sidebarHover
            "#1E1F22", // tabInactive
            "#2B2D30", // tabSelected
            "#2E436E", // selectionBg
            "#495439", // gitAdded
            "#374752", // gitModified
            "#4B3B3B", // gitDeleted
            "#393B40", // buttonBg
            "#1E1F22"  // inputBg
        };
    }

    static QString getStyleSheet(const Theme& t) {
        return QString(
            "/* Global Defaults */"
            "QWidget { background-color: %1; color: %7 !important; font-family: 'Inter', 'Segoe UI', sans-serif; font-size: 12px; }"
            "QMainWindow { background-color: %1; }"
            "QDialog { background-color: %1; }"
            "QToolTip { background-color: %2; color: %7 !important; border: 1px solid %3; padding: 4px; }"

            "/* Menus and Toolbars */"
            "QMenuBar { background-color: %1; color: %7 !important; border-bottom: 1px solid %3; padding: 4px; }"
            "QMenuBar::item { background-color: transparent; padding: 6px 12px; border-radius: 4px; }"
            "QMenuBar::item:selected { background-color: %14; color: %4 !important; }"
            "QMenu { background-color: %1; color: %7 !important; border: 1px solid %3; padding: 4px; }"
            "QMenu::item { padding: 8px 28px; border-radius: 4px; }"
            "QMenu::item:selected { background-color: %9; color: #FFFFFF !important; }"
            "QMenu::separator { height: 1px; background-color: %3; margin: 6px 0px; }"
            "QToolBar { background-color: %5; border: none; border-right: 1px solid %3; spacing: 4px; padding: 4px; }"
            "QToolBar#RightStrip { border-left: 1px solid %3; border-right: none; }"
            "QToolButton#ToolStripButton { background-color: transparent; border: none; border-radius: 6px; color: %7 !important; }"
            "QToolButton#ToolStripButton:hover { background-color: %14; }"
            "QToolButton#ToolStripButton:checked { color: %9 !important; background-color: %14; }"

            "/* DockWidgets and Panels */"
            "QDockWidget { color: %7 !important; font-size: 11px; font-weight: bold; border: none; }"
            "QDockWidget::title { background-color: %1; padding: 10px 14px; border-top: 1px solid %3; }"
            "QDockWidget > QWidget { background-color: %1; border: none; }"
            
            "/* Resizable Panes (Separators) */"
            "QMainWindow::separator { background-color: %3; width: 2px; height: 2px; }"
            "QMainWindow::separator:hover { background-color: %9; }"
            "QSplitter::handle { background-color: %3; }"
            "QSplitter::handle:hover { background-color: %9; }"

            "/* TreeView / Project Explorer */"
            "QTreeView { background-color: %1; color: %7 !important; border: none; outline: none; }"
            "QTreeView::item { height: 32px; padding: 4px; color: %7 !important; }"
            "QTreeView::item:hover { background-color: %14; color: %4 !important; }"
            "QTreeView::item:selected { background-color: %17; color: #FFFFFF !important; }"

            "/* Editor - Nuclear Visibility */"
            "QPlainTextEdit { background-color: %10; color: %11 !important; font-family: 'JetBrains Mono', monospace; font-size: 13px; border: none; }"
            "QTextEdit { background-color: %10; color: %11 !important; font-family: 'JetBrains Mono', monospace; font-size: 13px; border: none; }"
            "QTextEdit#TerminalConsole { background-color: %10; color: %11 !important; border: none; font-family: 'JetBrains Mono'; }"

            "/* Tabs */"
            "QTabWidget::pane { border-top: 1px solid %3; background-color: %10; }"
            "QTabBar::tab { background-color: transparent; color: %7 !important; padding: 10px 20px; border-bottom: 2px solid transparent; min-width: 80px; }"
            "QTabBar::tab:hover { background-color: %14; }"
            "QTabBar::tab:selected { background-color: %10; color: %4 !important; border-bottom: 2px solid %9; }"
            "QTabBar::close-button { border-radius: 2px; }"
            "QTabBar::close-button:hover { background-color: %19; }"

            "/* Status Bar */"
            "QStatusBar { background-color: %1; color: %7 !important; border-top: 1px solid %3; min-height: 30px; }"
            "QStatusBar QLabel { padding: 0px 12px; color: %7 !important; }"

            "/* Inputs and Buttons */"
            "QLineEdit { background-color: %22; color: %4 !important; border: 1px solid %3; border-radius: 4px; padding: 6px 10px; }"
            "QPushButton { background-color: %21; color: %4 !important; border: 1px solid %3; border-radius: 4px; padding: 8px 20px; font-weight: bold; }"
            "QPushButton:hover { background-color: %14; }"
        )
        .arg(t.windowBg)        // 1
        .arg(t.secondaryBg)     // 2
        .arg(t.borderColor)     // 3
        .arg(t.textColor)       // 4
        .arg(t.toolStripBg)     // 5
        .arg(t.headerBg)        // 6
        .arg(t.textColor)       // 7
        .arg(t.gutterBg)        // 8
        .arg(t.accentColor)     // 9
        .arg(t.editorBg)        // 10
        .arg(t.editorFg)        // 11
        .arg(t.editorLineHighlight) // 12
        .arg(t.gitAdded)        // 13
        .arg(t.sidebarHover)    // 14
        .arg(t.tabInactive)     // 15
        .arg(t.tabSelected)     // 16
        .arg(t.selectionBg)     // 17
        .arg(t.gitModified)     // 18
        .arg(t.gitDeleted)      // 19
        .arg("")                // 20
        .arg(t.buttonBg)        // 21
        .arg(t.inputBg);        // 22
    }

    static Theme getLightTheme() {
        return { "Light", "#F2F2F2", "#F2F2F2", "#FFFFFF", "#F2F2F2", "#D1D1D1", "#080808", "#999999", "#3574F0", "#FFFFFF", "#080808", "#F5F5F5", "#FFFFFF", "#E2E2E2", "#F2F2F2", "#FFFFFF", "#D0E8FF", "#E7F2E1", "#E2F0F9", "#F7E8E8", "#FFFFFF", "#FFFFFF" };
    }
};

#endif // THEMEMANAGER_H
