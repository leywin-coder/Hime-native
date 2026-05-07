cmake_minimum_required(VERSION 3.16)
project(hime_native_scintilla VERSION 0.1 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

find_package(PkgConfig REQUIRED)
pkg_check_modules(GTK3 REQUIRED gtk+-3.0 gmodule-2.0)

set(SCINTILLA_DIR ${CMAKE_CURRENT_SOURCE_DIR}/third_party/scintilla)
set(LEXILLA_DIR ${CMAKE_CURRENT_SOURCE_DIR}/third_party/lexilla)
set(SCINTILLA_LIB ${SCINTILLA_DIR}/bin/scintilla.a)
set(LEXILLA_LIB ${LEXILLA_DIR}/bin/liblexilla.so)

if(NOT EXISTS ${SCINTILLA_LIB})
  message(FATAL_ERROR "Missing ${SCINTILLA_LIB}. Run scripts/build_deps.sh first.")
endif()

add_executable(hime-native-scintilla
  src/main.cpp
)

target_include_directories(hime-native-scintilla PRIVATE
  ${GTK3_INCLUDE_DIRS}
  ${SCINTILLA_DIR}/include
  ${SCINTILLA_DIR}/gtk
  ${LEXILLA_DIR}/include
)

target_compile_options(hime-native-scintilla PRIVATE ${GTK3_CFLAGS_OTHER})
target_link_directories(hime-native-scintilla PRIVATE ${GTK3_LIBRARY_DIRS})
target_link_libraries(hime-native-scintilla PRIVATE
  ${SCINTILLA_LIB}
  ${GTK3_LIBRARIES}
  gmodule-2.0
  dl
  pthread
)

if(EXISTS ${LEXILLA_LIB})
  target_link_libraries(hime-native-scintilla PRIVATE ${LEXILLA_LIB})
  target_compile_definitions(hime-native-scintilla PRIVATE HIME_HAS_LEXILLA=1)
endif()
