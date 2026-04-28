#include "GitLogic.h"
#include <QProcess>
#include <QDir>
#include <QFileInfo>

GitLogic::GitLogic(QObject* parent) : QObject(parent) {}

bool GitLogic::isGitRepository(const QString& workspacePath) const {
    if (workspacePath.isEmpty()) return false;
    QProcess process;
    process.setWorkingDirectory(workspacePath);
    process.start("git", QStringList() << "rev-parse" << "--is-inside-work-tree");
    process.waitForFinished(1000);
    return process.exitCode() == 0;
}

QString GitLogic::currentBranch(const QString& workspacePath) const {
    if (!isGitRepository(workspacePath)) return "";
    QProcess process;
    process.setWorkingDirectory(workspacePath);
    process.start("git", QStringList() << "branch" << "--show-current");
    process.waitForFinished(1000);
    if (process.exitCode() == 0) {
        return QString::fromUtf8(process.readAllStandardOutput()).trimmed();
    }
    return "";
}

QStringList GitLogic::modifiedFiles(const QString& workspacePath) const {
    QStringList modified;
    if (!isGitRepository(workspacePath)) return modified;
    QProcess process;
    process.setWorkingDirectory(workspacePath);
    process.start("git", QStringList() << "status" << "--porcelain");
    process.waitForFinished(1000);
    
    if (process.exitCode() == 0) {
        QString output = QString::fromUtf8(process.readAllStandardOutput());
        QStringList lines = output.split('\n', Qt::SkipEmptyParts);
        for (const QString& line : lines) {
            if (line.length() > 3) {
                // Lines are formatted like ' M file.txt'
                modified.append(line.mid(3).trimmed());
            }
        }
    }
    return modified;
}

void GitLogic::refresh(const QString& workspacePath) {
    if (isGitRepository(workspacePath)) {
        emit branchChanged(currentBranch(workspacePath));
        emit statusChanged(modifiedFiles(workspacePath));
    } else {
        emit branchChanged("");
        emit statusChanged(QStringList());
    }
}
