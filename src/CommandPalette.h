#ifndef COMMANDPALETTE_H
#define COMMANDPALETTE_H

#include <QDialog>
#include <QLineEdit>
#include <QListWidget>
#include <QVBoxLayout>

class CommandPalette : public QDialog
{
    Q_OBJECT

public:
    explicit CommandPalette(QWidget *parent = nullptr);
    
    void setPlaceholder(const QString &text);
    void setItems(const QStringList &items);
    void setMode(const QString &mode); // "command", "file", "search"

signals:
    void itemSelected(const QString &item);
    void textChanged(const QString &text);

protected:
    void keyPressEvent(QKeyEvent *event) override;

private:
    QLineEdit *m_lineEdit;
    QListWidget *m_listWidget;
    QString m_mode;
};

#endif // COMMANDPALETTE_H
