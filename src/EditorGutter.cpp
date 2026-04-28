#include "EditorGutter.h"
#include "CodeEditor.h"
#include <QPainter>
#include <QTextBlock>
#include <QMouseEvent>

EditorGutter::EditorGutter(CodeEditor *editor)
    : QWidget(editor), m_editor(editor)
{
    // Styling handled via paintEvent and parent theme
}

QSize EditorGutter::sizeHint() const
{
    int totalWidth = m_breakpointAreaWidth + calculateLineNumberWidth() + m_gitIndicatorWidth + m_foldingAreaWidth;
    return QSize(totalWidth, 0);
}

int EditorGutter::calculateLineNumberWidth() const
{
    int digits = 1;
    int max = qMax(1, m_editor->blockCount());
    while (max >= 10) {
        max /= 10;
        digits++;
    }
    return 10 + m_editor->fontMetrics().horizontalAdvance(QLatin1Char('9')) * digits;
}

void EditorGutter::paintEvent(QPaintEvent *event)
{
    QPainter painter(this);
    const Theme &theme = m_editor->currentTheme;
    
    painter.fillRect(event->rect(), QColor(theme.editorBg)); // Background

    QTextBlock block = m_editor->firstVisibleBlock();
    int blockNumber = block.blockNumber();
    
    // Get editor metrics
    int top = qRound(m_editor->blockBoundingGeometry(block).translated(m_editor->contentOffset()).top());
    int bottom = top + qRound(m_editor->blockBoundingRect(block).height());

    int lineNumWidth = calculateLineNumberWidth();

    while (block.isValid() && top <= event->rect().bottom()) {
        if (block.isVisible() && bottom >= event->rect().top()) {
            
            // 1. Draw Breakpoint Area (Placeholder)
            if (blockNumber == 2) { 
                drawBreakpoint(painter, top, bottom - top);
            }

            // 2. Draw Line Number
            QString number = QString::number(blockNumber + 1);
            painter.setPen(QColor(theme.disabledTextColor)); 
            painter.drawText(m_breakpointAreaWidth, top, lineNumWidth - 5, m_editor->fontMetrics().height(),
                             Qt::AlignRight | Qt::AlignVCenter, number);

            // 3. Draw Git Indicator
            if (blockNumber % 10 == 0) {
                drawGitIndicator(painter, top, bottom - top, QColor(theme.gitAdded));
            } else if (blockNumber % 15 == 0) {
                drawGitIndicator(painter, top, bottom - top, QColor(theme.gitModified));
            }

            // 4. Draw Folding Arrow (Placeholder)
            if (block.text().trimmed().endsWith("{")) {
                drawFoldingArrow(painter, top, bottom - top, true);
            }
        }

        block = block.next();
        top = bottom;
        bottom = top + qRound(m_editor->blockBoundingRect(block).height());
        ++blockNumber;
    }
}

void EditorGutter::drawBreakpoint(QPainter &painter, int y, int height)
{
    painter.save();
    painter.setRenderHint(QPainter::Antialiasing);
    painter.setBrush(QColor("#E53935"));
    painter.setPen(Qt::NoPen);
    int size = 10;
    painter.drawEllipse(m_breakpointAreaWidth / 2 - size / 2, y + (height - size) / 2, size, size);
    painter.restore();
}

void EditorGutter::drawFoldingArrow(QPainter &painter, int y, int height, bool expanded)
{
    painter.save();
    painter.setRenderHint(QPainter::Antialiasing);
    const Theme &theme = m_editor->currentTheme;
    painter.setPen(QColor(theme.disabledTextColor));
    painter.setBrush(QColor(theme.disabledTextColor));

    int x = m_breakpointAreaWidth + calculateLineNumberWidth() + m_gitIndicatorWidth + 4;
    int centerY = y + height / 2;
    
    if (expanded) {
        QPointF points[3] = {
            QPointF(x, centerY - 3),
            QPointF(x + 8, centerY - 3),
            QPointF(x + 4, centerY + 2)
        };
        painter.drawPolygon(points, 3);
    } else {
        QPointF points[3] = {
            QPointF(x + 2, centerY - 4),
            QPointF(x + 2, centerY + 4),
            QPointF(x + 7, centerY)
        };
        painter.drawPolygon(points, 3);
    }
    painter.restore();
}

void EditorGutter::drawGitIndicator(QPainter &painter, int y, int height, const QColor &color)
{
    int x = m_breakpointAreaWidth + calculateLineNumberWidth();
    painter.fillRect(x, y, m_gitIndicatorWidth, height, color);
}

void EditorGutter::mousePressEvent(QMouseEvent *event)
{
    if (event->position().x() < m_breakpointAreaWidth) {
        update();
    }
    QWidget::mousePressEvent(event);
}
