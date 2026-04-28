#include "LspClient.h"
#include <QDebug>
#include <QCoreApplication>
#include <QJsonArray>

LspClient::LspClient(const QString &serverPath, const QString &rootPath, QObject *parent)
    : QObject(parent), rootPath(rootPath)
{
    process = new QProcess(this);
    connect(process, &QProcess::readyReadStandardOutput, this, &LspClient::onReadyRead);
    connect(process, &QProcess::readyReadStandardError, this, &LspClient::onReadyReadStandardError);
    connect(process, &QProcess::errorOccurred, this, &LspClient::onError);

    process->startCommand(serverPath);
}

LspClient::~LspClient()
{
    if (process->state() == QProcess::Running) {
        process->terminate();
        if (!process->waitForFinished(1000)) {
            process->kill();
        }
    }
}

void LspClient::onReadyReadStandardError()
{
    QByteArray errorData = process->readAllStandardError();
    qDebug() << "LSP Error:" << errorData;
    emit logMessage("LSP Error: " + QString::fromUtf8(errorData));
}

void LspClient::initialize()
{
    QJsonObject params;
    params["processId"] = (int)qApp->applicationPid();
    params["rootPath"] = rootPath;
    params["rootUri"] = "file://" + rootPath;
    
    QJsonObject capabilities;
    QJsonObject textDocument;
    QJsonObject synchronization;
    synchronization["dynamicRegistration"] = false;
    synchronization["willSave"] = false;
    synchronization["willSaveWaitUntil"] = false;
    synchronization["didSave"] = true;
    textDocument["synchronization"] = synchronization;
    capabilities["textDocument"] = textDocument;
    
    params["capabilities"] = capabilities;

    sendRequest("initialize", params);
}

void LspClient::didOpen(const QString &fileUri, const QString &languageId, const QString &text)
{
    fileVersions[fileUri] = 1;
    QJsonObject params;
    QJsonObject textDocument;
    textDocument["uri"] = fileUri;
    textDocument["languageId"] = languageId;
    textDocument["version"] = 1;
    textDocument["text"] = text;
    params["textDocument"] = textDocument;

    sendNotification("textDocument/didOpen", params);
}

void LspClient::didChange(const QString &fileUri, const QString &text)
{
    int version = ++fileVersions[fileUri];
    QJsonObject params;
    QJsonObject textDocument;
    textDocument["uri"] = fileUri;
    textDocument["version"] = version;
    params["textDocument"] = textDocument;

    QJsonArray contentChanges;
    QJsonObject change;
    change["text"] = text;
    contentChanges.append(change);
    params["contentChanges"] = contentChanges;

    sendNotification("textDocument/didChange", params);
}

void LspClient::sendRequest(const QString &method, const QJsonObject &params)
{
    QJsonObject request;
    request["jsonrpc"] = "2.0";
    request["id"] = ++requestId;
    request["method"] = method;
    request["params"] = params;

    writeMessage(request);
}

void LspClient::sendNotification(const QString &method, const QJsonObject &params)
{
    QJsonObject notification;
    notification["jsonrpc"] = "2.0";
    notification["method"] = method;
    notification["params"] = params;

    writeMessage(notification);
}

void LspClient::writeMessage(const QJsonObject &json)
{
    QByteArray content = QJsonDocument(json).toJson(QJsonDocument::Compact);
    QByteArray message = "Content-Length: " + QByteArray::number(content.size()) + "\r\n\r\n" + content;
    process->write(message);
}

void LspClient::onReadyRead()
{
    buffer.append(process->readAllStandardOutput());
    
    // Very basic LSP header parsing
    while (buffer.contains("Content-Length: ")) {
        int index = buffer.indexOf("Content-Length: ");
        int endOfHeader = buffer.indexOf("\r\n\r\n", index);
        if (endOfHeader == -1) break;

        int length = buffer.mid(index + 16, endOfHeader - (index + 16)).toInt();
        if (buffer.size() < endOfHeader + 4 + length) break;

        QByteArray jsonData = buffer.mid(endOfHeader + 4, length);
        buffer.remove(0, endOfHeader + 4 + length);

        QJsonDocument doc = QJsonDocument::fromJson(jsonData);
        if (doc.isObject()) {
            QJsonObject msg = doc.object();
            if (msg.contains("method") && msg["method"] == "textDocument/publishDiagnostics") {
                emit diagnosticReceived(msg["params"].toObject());
            }
        }
    }
}

void LspClient::onError(QProcess::ProcessError error)
{
    qWarning() << "LSP Process Error:" << error;
}
