#include <gtk/gtk.h>

#include <cstdint>
#include <cstring>
#include <string>

#include "Scintilla.h"
#include "SciLexer.h"
#include "ScintillaWidget.h"
#include "ILexer.h"
#include "Lexilla.h"

namespace {

sptr_t sci(GtkWidget *editor, unsigned int message, uptr_t wParam = 0, sptr_t lParam = 0) {
    return scintilla_send_message(SCINTILLA(editor), message, wParam, lParam);
}

void configure_editor(GtkWidget *editor) {
    sci(editor, SCI_SETCODEPAGE, SC_CP_UTF8);
    sci(editor, SCI_SETMARGINWIDTHN, 0, 48);
    sci(editor, SCI_SETMARGINTYPEN, 0, SC_MARGIN_NUMBER);
    sci(editor, SCI_SETWRAPMODE, SC_WRAP_NONE);
    sci(editor, SCI_SETINDENTATIONGUIDES, SC_IV_LOOKBOTH);
    sci(editor, SCI_SETTABWIDTH, 4);
    sci(editor, SCI_SETUSETABS, 0);

    const char *sample =
        "// Hime Native Scintilla prototype\\n"
        "// GTK3 shell, direct Scintilla widget, Lexilla loaded natively.\\n\\n"
        "#include <gtk/gtk.h>\\n\\n"
        "int main() {\\n"
        "    return 0;\\n"
        "}\\n";
    sci(editor, SCI_SETTEXT, 0, reinterpret_cast<sptr_t>(sample));

    sci(editor, SCI_STYLESETFORE, STYLE_DEFAULT, 0xD4D4D4);
    sci(editor, SCI_STYLESETBACK, STYLE_DEFAULT, 0x1E1E1E);
    sci(editor, SCI_STYLESETFORE, STYLE_LINENUMBER, 0x858585);
    sci(editor, SCI_STYLESETBACK, STYLE_LINENUMBER, 0x252526);
    sci(editor, SCI_STYLECLEARALL);

    sci(editor, SCI_SETILEXER, 0, reinterpret_cast<sptr_t>(CreateLexer("cpp")));
    sci(editor, SCI_STYLESETFORE, SCE_C_COMMENT, 0x57A64A);
    sci(editor, SCI_STYLESETFORE, SCE_C_COMMENTLINE, 0x57A64A);
    sci(editor, SCI_STYLESETFORE, SCE_C_WORD, 0x569CD6);
    sci(editor, SCI_STYLESETFORE, SCE_C_STRING, 0xCE9178);
    sci(editor, SCI_STYLESETFORE, SCE_C_PREPROCESSOR, 0xC586C0);
    const char *keywords = "alignas alignof auto bool break case catch char class const constexpr continue double else enum false float for if int namespace new nullptr private protected public return static struct switch true using void while";
    sci(editor, SCI_SETKEYWORDS, 0, reinterpret_cast<sptr_t>(keywords));
    sci(editor, SCI_COLOURISE, 0, -1);
}

void on_destroy(GtkWidget *, gpointer) {
    scintilla_release_resources();
    gtk_main_quit();
}

} // namespace

int main(int argc, char **argv) {
    gtk_init(&argc, &argv);

    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), "Hime Native Scintilla Prototype");
    gtk_window_set_default_size(GTK_WINDOW(window), 1000, 700);
    g_signal_connect(window, "destroy", G_CALLBACK(on_destroy), nullptr);

    GtkWidget *editor = scintilla_new();
    configure_editor(editor);
    gtk_container_add(GTK_CONTAINER(window), editor);

    gtk_widget_show_all(window);
    gtk_main();
    return 0;
}
