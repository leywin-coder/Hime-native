#ifndef EDITORGUTTER_H
#define EDITORGUTTER_H

#include <QWidget>
#include <QPainter>
#include <QTextBlock>

class CodeEditor;

class EditorGutter : public QWidget
{
    Q_OBJECT

public:
    explicit EditorGutter(CodeEditor *editor);

    QSize sizeHint() const override;

protected:
    void paintEvent(QPaintEvent *event) override;
    void mousePressEvent(QMouseEvent *event) override;

private:
    CodeEditor *m_editor;
    
    // Width configuration for the different gutter sections
    const int m_breakpointAreaWidth = 24;
    const int m_gitIndicatorWidth = 4;
    const int m_foldingAreaWidth = 16;
    
    int calculateLineNumberWidth() const;
    void drawBreakpoint(QPainter &painter, int y, int height);
    void drawFoldingArrow(QPainter &painter, int y, int height, bool expanded);
    void drawGitIndicator(QPainter &painter, int y, int height, const QColor &color);
};

#endif // EDITORGUTTER_H
