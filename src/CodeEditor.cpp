#include "CodeEditor.h"
#include "EditorGutter.h"
#include <QPainter>
#include <QTextBlock>

CodeEditor::CodeEditor(QWidget *parent) : QPlainTextEdit(parent)
{
    currentTheme = ThemeManager::getDarkTheme();
    m_gutter = new EditorGutter(this);

    connect(this, &CodeEditor::blockCountChanged, this, &CodeEditor::updateLineNumberAreaWidth);
    connect(this, &CodeEditor::updateRequest, this, &CodeEditor::updateLineNumberArea);
    connect(this, &CodeEditor::cursorPositionChanged, this, &CodeEditor::highlightCurrentLine);
    connect(this, &CodeEditor::cursorPositionChanged, this, &CodeEditor::matchParentheses);

    updateLineNumberAreaWidth(0);
    highlightCurrentLine();

    // Set editor colors to match dark theme
    setLineWrapMode(QPlainTextEdit::NoWrap);
}

void CodeEditor::setTheme(const Theme &theme)
{
    currentTheme = theme;
    highlightCurrentLine();
    m_gutter->update();
}


void CodeEditor::keyPressEvent(QKeyEvent *e)
{
    // Tab indentation
    if (e->key() == Qt::Key_Tab) {
        insertPlainText("    ");
        return;
    }

    // Auto-indentation
    if (e->key() == Qt::Key_Return || e->key() == Qt::Key_Enter) {
        QString currentLine = textCursor().block().text();
        int indent = 0;
        while (indent < currentLine.length() && currentLine[indent].isSpace()) {
            indent++;
        }
        QString indentStr = currentLine.left(indent);
        if (currentLine.trimmed().endsWith('{')) {
            indentStr += "    ";
        }
        QPlainTextEdit::keyPressEvent(e);
        insertPlainText(indentStr);
        return;
    }

    // Bracket auto-pairing
    QChar ch;
    if (e->key() == Qt::Key_ParenLeft) ch = ')';
    else if (e->key() == Qt::Key_BraceLeft) ch = '}';
    else if (e->key() == Qt::Key_BracketLeft) ch = ']';
    else if (e->key() == Qt::Key_QuoteDbl) ch = '"';
    else if (e->key() == Qt::Key_QuoteLeft) ch = '\'';

    if (!ch.isNull()) {
        QPlainTextEdit::keyPressEvent(e);
        int pos = textCursor().position();
        insertPlainText(ch);
        QTextCursor cursor = textCursor();
        cursor.setPosition(pos);
        setTextCursor(cursor);
        return;
    }

    QPlainTextEdit::keyPressEvent(e);
}

void CodeEditor::matchParentheses()
{
    QList<QTextEdit::ExtraSelection> selections = extraSelections();
    
    // Clean previous bracket highlights (keep current line highlight if any)
    for (int i = 0; i < selections.size(); ++i) {
        if (selections[i].format.property(QTextFormat::UserProperty).toInt() == 1) {
            selections.removeAt(i--);
        }
    }

    QTextBlock block = textCursor().block();
    int pos = textCursor().position() - block.position();
    QString text = block.text();

    auto addHighlight = [&](int p) {
        QTextEdit::ExtraSelection sel;
        sel.format.setBackground(QColor("#3e3e3e"));
        sel.format.setForeground(Qt::white);
        sel.format.setProperty(QTextFormat::UserProperty, 1);
        sel.cursor = textCursor();
        sel.cursor.setPosition(p);
        sel.cursor.movePosition(QTextCursor::NextCharacter, QTextCursor::KeepAnchor);
        selections.append(sel);
    };

    if (pos > 0 && pos <= text.length()) {
        QChar c = text[pos-1];
        if (c == '(') findMatchingParenthesis(textCursor().position()-1, '(', ')', true);
        else if (c == ')') findMatchingParenthesis(textCursor().position()-1, ')', '(', false);
        else if (c == '{') findMatchingParenthesis(textCursor().position()-1, '{', '}', true);
        else if (c == '}') findMatchingParenthesis(textCursor().position()-1, '}', '{', false);
        else if (c == '[') findMatchingParenthesis(textCursor().position()-1, '[', ']', true);
        else if (c == ']') findMatchingParenthesis(textCursor().position()-1, ']', '[', false);
    }
}

void CodeEditor::findMatchingParenthesis(int pos, QChar open, QChar close, bool forward)
{
    int counter = 0;
    int current = pos;
    QString fullText = document()->toPlainText();

    while (forward ? current < fullText.length() : current >= 0) {
        QChar c = fullText[current];
        if (c == open) counter++;
        else if (c == close) counter--;

        if (counter == 0) {
            QList<QTextEdit::ExtraSelection> selections = extraSelections();
            auto highlight = [&](int p) {
                QTextEdit::ExtraSelection sel;
                sel.format.setBackground(QColor("#4e4e4e"));
                sel.format.setProperty(QTextFormat::UserProperty, 1);
                sel.cursor = textCursor();
                sel.cursor.setPosition(p);
                sel.cursor.movePosition(QTextCursor::NextCharacter, QTextCursor::KeepAnchor);
                selections.append(sel);
            };
            highlight(pos);
            highlight(current);
            setExtraSelections(selections);
            return;
        }
        forward ? current++ : current--;
    }
}


int CodeEditor::lineNumberAreaWidth()
{
    return m_gutter->sizeHint().width();
}

void CodeEditor::updateLineNumberAreaWidth(int /* newBlockCount */)
{
    setViewportMargins(lineNumberAreaWidth(), 0, 0, 0);
}

void CodeEditor::updateLineNumberArea(const QRect &rect, int dy)
{
    if (dy)
        m_gutter->scroll(0, dy);
    else
        m_gutter->update(0, rect.y(), m_gutter->width(), rect.height());

    if (rect.contains(viewport()->rect()))
        updateLineNumberAreaWidth(0);
}

void CodeEditor::resizeEvent(QResizeEvent *e)
{
    QPlainTextEdit::resizeEvent(e);

    QRect cr = contentsRect();
    m_gutter->setGeometry(QRect(cr.left(), cr.top(), lineNumberAreaWidth(), cr.height()));
}

void CodeEditor::highlightCurrentLine()
{
    QList<QTextEdit::ExtraSelection> extraSelections;

    if (!isReadOnly()) {
        QTextEdit::ExtraSelection selection;

        QColor lineColor = QColor(currentTheme.editorLineHighlight);

        selection.format.setBackground(lineColor);
        selection.format.setProperty(QTextFormat::FullWidthSelection, true);
        selection.cursor = textCursor();
        selection.cursor.clearSelection();
        extraSelections.append(selection);
    }

    setExtraSelections(extraSelections);
}

