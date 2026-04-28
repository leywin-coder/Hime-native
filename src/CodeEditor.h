#ifndef CODEEDITOR_H
#define CODEEDITOR_H

#include <QPlainTextEdit>
#include <QWidget>
#include <QTextBlock>

#include "ThemeManager.h"

class EditorGutter;

class CodeEditor : public QPlainTextEdit
{
    Q_OBJECT

public:
    CodeEditor(QWidget *parent = nullptr);

    int lineNumberAreaWidth();
    void setTheme(const Theme &theme);

    // Public wrappers for protected methods used by EditorGutter
    QTextBlock firstVisibleBlock() const { return QPlainTextEdit::firstVisibleBlock(); }
    QRectF blockBoundingGeometry(const QTextBlock &block) const { return QPlainTextEdit::blockBoundingGeometry(block); }
    QRectF blockBoundingRect(const QTextBlock &block) const { return QPlainTextEdit::blockBoundingRect(block); }
    QPointF contentOffset() const { return QPlainTextEdit::contentOffset(); }

    Theme currentTheme;

protected:
    void resizeEvent(QResizeEvent *event) override;
    void keyPressEvent(QKeyEvent *event) override;

private slots:
    void updateLineNumberAreaWidth(int newBlockCount);
    void highlightCurrentLine();
    void updateLineNumberArea(const QRect &rect, int dy);
    void matchParentheses();

private:
    EditorGutter *m_gutter;
    void findMatchingParenthesis(int pos, QChar open, QChar close, bool forward);
};

// LineNumberArea class removed, replaced by EditorGutter in its own file


#endif // CODEEDITOR_H
