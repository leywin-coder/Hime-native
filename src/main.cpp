#include <QApplication>
#include <QStyleFactory>
#include <QPalette>
#include "MainWindow.h"
#include "ThemeManager.h"

int main(int argc, char *argv[])
{
    // THE ABSOLUTE FIX: Force Qt to ignore all KDE system settings before anything starts
    qputenv("QT_QPA_PLATFORMTHEME", "");
    qputenv("QT_STYLE_OVERRIDE", "fusion");
    QApplication::setDesktopSettingsAware(false);

    QApplication::setStyle(QStyleFactory::create("Fusion"));

    QApplication app(argc, argv);
    
    // Manually construct a QPalette that perfectly matches our Dark Theme
    Theme theme = ThemeManager::getDarkTheme();
    QPalette darkPalette;
    darkPalette.setColor(QPalette::Window, QColor(theme.windowBg));
    darkPalette.setColor(QPalette::WindowText, QColor(theme.textColor));
    darkPalette.setColor(QPalette::Base, QColor(theme.editorBg));
    darkPalette.setColor(QPalette::AlternateBase, QColor(theme.secondaryBg));
    darkPalette.setColor(QPalette::ToolTipBase, QColor(theme.secondaryBg));
    darkPalette.setColor(QPalette::ToolTipText, QColor(theme.textColor));
    darkPalette.setColor(QPalette::Text, QColor(theme.editorFg));
    darkPalette.setColor(QPalette::Button, QColor(theme.buttonBg));
    darkPalette.setColor(QPalette::ButtonText, QColor(theme.textColor));
    darkPalette.setColor(QPalette::BrightText, Qt::red);
    darkPalette.setColor(QPalette::Link, QColor(theme.accentColor));
    darkPalette.setColor(QPalette::Highlight, QColor(theme.selectionBg));
    darkPalette.setColor(QPalette::HighlightedText, Qt::white);

    app.setPalette(darkPalette);
    app.setStyleSheet(ThemeManager::getStyleSheet(theme));

    MainWindow w;
    w.show();

    return app.exec();
}
