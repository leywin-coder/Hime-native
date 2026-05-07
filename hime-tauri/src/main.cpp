#include <gtk/gtk.h>
#include <glib.h>
#include <fstream>
#include <sstream>
#include <string>

#include "Scintilla.h"
#include "SciLexer.h"
#include "ScintillaWidget.h"

namespace {
GtkWidget *editor = nullptr;
GtkWidget *status = nullptr;
std::string currentPath;

sptr_t sci(unsigned int msg, uptr_t wParam = 0, sptr_t lParam = 0) {
    return scintilla_send_message(SCINTILLA(editor), msg, wParam, lParam);
}

std::string readFile(const std::string &path) {
    std::ifstream file(path, std::ios::binary);
    std::ostringstream buffer;
    buffer << file.rdbuf();
    return buffer.str();
}

void updateMemoryStatus() {
    std::ifstream statm("/proc/self/statm");
    unsigned long totalPages = 0;
    unsigned long residentPages = 0;
    statm >> totalPages >> residentPages;
    const double mib = residentPages * 4096.0 / 1024.0 / 1024.0;
    std::string text = "Memory: " + std::to_string(static_cast<int>(mib)) + " MiB";
    if (!currentPath.empty()) text += "  |  " + currentPath;
    gtk_label_set_text(GTK_LABEL(status), text.c_str());
}

gboolean memoryTick(gpointer) {
    updateMemoryStatus();
    return G_SOURCE_CONTINUE;
}

void configureEditor() {
    sci(SCI_SETTECHNOLOGY, SC_TECHNOLOGY_DEFAULT);
    sci(SCI_SETMULTIPLESELECTION, 1);
    sci(SCI_SETADDITIONALSELECTIONTYPING, 1);
    sci(SCI_SETMARGINWIDTHN, 0, 48);
    sci(SCI_SETMARGINTYPEN, 0, SC_MARGIN_NUMBER);
    sci(SCI_STYLESETFORE, STYLE_DEFAULT, 0xD6D6D6);
    sci(SCI_STYLESETBACK, STYLE_DEFAULT, 0x1E1E1E);
    sci(SCI_STYLESETFORE, STYLE_LINENUMBER, 0x858585);
    sci(SCI_STYLESETBACK, STYLE_LINENUMBER, 0x252526);
    sci(SCI_STYLESETFORE, STYLE_BRACELIGHT, 0xFFFFFF);
    sci(SCI_STYLESETBACK, STYLE_BRACELIGHT, 0x094771);
    sci(SCI_STYLECLEARALL);
    sci(SCI_SETCARETFORE, 0xFFFFFF);
    sci(SCI_SETSELFORE, 1, 0xFFFFFF);
    sci(SCI_SETSELBACK, 1, 0x264F78);
    sci(SCI_SETWRAPMODE, SC_WRAP_NONE);
    sci(SCI_SETTABWIDTH, 2);
    sci(SCI_SETUSETABS, 0);
    sci(SCI_SETINDENTATIONGUIDES, SC_IV_LOOKBOTH);
}

void openPath(const std::string &path) {
    const std::string content = readFile(path);
    currentPath = path;
    sci(SCI_SETTEXT, 0, reinterpret_cast<sptr_t>(content.c_str()));
    sci(SCI_EMPTYUNDOBUFFER);
    sci(SCI_SETSAVEPOINT);
    updateMemoryStatus();
}

void onOpen(GtkWidget *, gpointer window) {
    GtkWidget *dialog = gtk_file_chooser_dialog_new(
        "Open File", GTK_WINDOW(window), GTK_FILE_CHOOSER_ACTION_OPEN,
        "Cancel", GTK_RESPONSE_CANCEL, "Open", GTK_RESPONSE_ACCEPT, nullptr);
    if (gtk_dialog_run(GTK_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT) {
        char *filename = gtk_file_chooser_get_filename(GTK_FILE_CHOOSER(dialog));
        if (filename) {
            openPath(filename);
            g_free(filename);
        }
    }
    gtk_widget_destroy(dialog);
}

void onSave(GtkWidget *, gpointer) {
    if (currentPath.empty()) return;
    const auto length = sci(SCI_GETTEXTLENGTH);
    std::string content(static_cast<size_t>(length) + 1, '\0');
    sci(SCI_GETTEXT, content.size(), reinterpret_cast<sptr_t>(content.data()));
    content.resize(static_cast<size_t>(length));
    std::ofstream out(currentPath, std::ios::binary);
    out << content;
    sci(SCI_SETSAVEPOINT);
}
}

int main(int argc, char **argv) {
    gtk_init(&argc, &argv);

    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), "Hime Native Scintilla");
    gtk_window_set_default_size(GTK_WINDOW(window), 1100, 720);
    g_signal_connect(window, "destroy", G_CALLBACK(gtk_main_quit), nullptr);

    GtkWidget *root = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
    gtk_container_add(GTK_CONTAINER(window), root);

    GtkWidget *toolbar = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 4);
    gtk_box_pack_start(GTK_BOX(root), toolbar, FALSE, FALSE, 4);
    GtkWidget *openButton = gtk_button_new_with_label("Open");
    GtkWidget *saveButton = gtk_button_new_with_label("Save");
    gtk_box_pack_start(GTK_BOX(toolbar), openButton, FALSE, FALSE, 0);
    gtk_box_pack_start(GTK_BOX(toolbar), saveButton, FALSE, FALSE, 0);

    editor = scintilla_new();
    configureEditor();
    gtk_box_pack_start(GTK_BOX(root), editor, TRUE, TRUE, 0);

    status = gtk_label_new("Memory: ...");
    gtk_widget_set_halign(status, GTK_ALIGN_START);
    gtk_box_pack_start(GTK_BOX(root), status, FALSE, FALSE, 4);

    g_signal_connect(openButton, "clicked", G_CALLBACK(onOpen), window);
    g_signal_connect(saveButton, "clicked", G_CALLBACK(onSave), nullptr);
    g_timeout_add_seconds(1, memoryTick, nullptr);

    if (argc > 1) openPath(argv[1]);
    updateMemoryStatus();
    gtk_widget_show_all(window);
    gtk_main();
    return 0;
}
