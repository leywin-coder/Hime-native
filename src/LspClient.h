#ifndef LSPCLIENT_H
#define LSPCLIENT_H

#include <QObject>
#include <QProcess>
#include <QJsonObject>
#include <QJsonDocument>

class LspClient : public QObject
{
    Q_OBJECT
public:
    explicit LspClient(const QString &serverPath, const QString &rootPath, QObject *parent = nullptr);
    ~LspClient();

    void initialize();
    void didOpen(const QString &fileUri, const QString &languageId, const QString &text);
    void didChange(const QString &fileUri, const QString &text);

signals:
    void diagnosticReceived(const QJsonObject &params);
    void logMessage(const QString &msg);

private slots:
    void onReadyRead();
    void onReadyReadStandardError();
    void onError(QProcess::ProcessError error);

private:
    void sendRequest(const QString &method, const QJsonObject &params);
    void sendNotification(const QString &method, const QJsonObject &params);
    void writeMessage(const QJsonObject &json);

    QProcess *process;
    QString rootPath;
    int requestId = 0;
    QByteArray buffer;
    QMap<QString, int> fileVersions;
};

#endif // LSPCLIENT_H
