#ifndef STATUSBARLOGIC_H
#define STATUSBARLOGIC_H

#include <QObject>
#include <QString>
#include <QPlainTextEdit>

class GitLogic;

class StatusBarLogic : public QObject {
    Q_OBJECT
public:
    explicit StatusBarLogic(QObject* parent = nullptr);

    void setEditor(QPlainTextEdit* editor);
    void setWorkspacePath(const QString& path);
    void setGitLogic(GitLogic* gitLogic);

    QString currentPositionText() const;
    QString currentEncoding() const;
    QString currentBranch() const;

signals:
    void positionChanged(const QString& positionText);
    void encodingChanged(const QString& encodingText);
    void branchChanged(const QString& branchText);

private slots:
    void onCursorPositionChanged();
    void updateGitInfo();

private:
    QPlainTextEdit* m_editor = nullptr;
    GitLogic* m_gitLogic = nullptr;
    QString m_workspacePath;
    QString m_encoding = "UTF-8";
    QString m_branchText = "Git: None";
};

#endif // STATUSBARLOGIC_H
