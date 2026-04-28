cmake_minimum_required(VERSION 3.16)
project(HimeNative VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Qt settings
set(CMAKE_AUTOMOC ON)
set(CMAKE_AUTORCC ON)
set(CMAKE_AUTOUIC ON)

# Find Qt 6
find_package(Qt6 COMPONENTS Core Gui Widgets REQUIRED)

# Source files
set(SOURCES
    src/main.cpp
    src/MainWindow.cpp
    src/MainWindow.h
    src/CodeEditor.cpp
    src/CodeEditor.h
    src/Highlighter.cpp
    src/Highlighter.h
    src/LspClient.cpp
    src/LspClient.h
    src/ThemeManager.h
    src/TitleBarWidget.cpp
    src/TitleBarWidget.h
    src/ToolWindowStrip.cpp
    src/ToolWindowStrip.h
    src/BottomPanel.cpp
    src/BottomPanel.h
    src/TerminalWidget.cpp
    src/TerminalWidget.h
    src/EditorGutter.cpp
    src/EditorGutter.h
    src/GitLogic.cpp
    src/GitLogic.h
    src/StatusBarLogic.cpp
    src/StatusBarLogic.h
    src/CommandPalette.cpp
    src/CommandPalette.h
)

# Executable
add_executable(HimeNative ${SOURCES})

# Link libraries
target_link_libraries(HimeNative PRIVATE Qt6::Core Qt6::Gui Qt6::Widgets util)
