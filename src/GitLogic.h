#ifndef GITLOGIC_H
#define GITLOGIC_H

#include <QObject>
#include <QString>
#include <QStringList>

class GitLogic : public QObject {
    Q_OBJECT
public:
    explicit GitLogic(QObject* parent = nullptr);

    bool isGitRepository(const QString& workspacePath) const;
    QString currentBranch(const QString& workspacePath) const;
    QStringList modifiedFiles(const QString& workspacePath) const;

signals:
    void branchChanged(const QString& newBranch);
    void statusChanged(const QStringList& modifiedFiles);

public slots:
    void refresh(const QString& workspacePath);
};

#endif // GITLOGIC_H
