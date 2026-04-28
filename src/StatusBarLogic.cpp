#include "StatusBarLogic.h"
#include "GitLogic.h"
#include <QTextCursor>
#include <QTextBlock>

StatusBarLogic::StatusBarLogic(QObject* parent) : QObject(parent) {}

void StatusBarLogic::setEditor(QPlainTextEdit* editor) {
    if (m_editor) {
        disconnect(m_editor, &QPlainTextEdit::cursorPositionChanged, this, &StatusBarLogic::onCursorPositionChanged);
    }
    m_editor = editor;
    if (m_editor) {
        connect(m_editor, &QPlainTextEdit::cursorPositionChanged, this, &StatusBarLogic::onCursorPositionChanged);
        onCursorPositionChanged();
    }
}

void StatusBarLogic::setWorkspacePath(const QString& path) {
    m_workspacePath = path;
    updateGitInfo();
}

void StatusBarLogic::setGitLogic(GitLogic* gitLogic) {
    if (m_gitLogic) {
        disconnect(m_gitLogic, &GitLogic::branchChanged, this, nullptr);
    }
    m_gitLogic = gitLogic;
    if (m_gitLogic) {
        connect(m_gitLogic, &GitLogic::branchChanged, this, [this](const QString& branch) {
            m_branchText = branch.isEmpty() ? "Git: None" : branch;
            emit branchChanged(m_branchText);
        });
        updateGitInfo();
    }
}

QString StatusBarLogic::currentPositionText() const {
    if (!m_editor) return "Ln 1, Col 1";
    QTextCursor cursor = m_editor->textCursor();
    int line = cursor.blockNumber() + 1;
    int col = cursor.columnNumber() + 1;
    return QString("Ln %1, Col %2").arg(line).arg(col);
}

QString StatusBarLogic::currentEncoding() const {
    return m_encoding;
}

QString StatusBarLogic::currentBranch() const {
    return m_branchText;
}

void StatusBarLogic::onCursorPositionChanged() {
    emit positionChanged(currentPositionText());
}

void StatusBarLogic::updateGitInfo() {
    if (m_gitLogic && !m_workspacePath.isEmpty()) {
        m_gitLogic->refresh(m_workspacePath);
    }
}
