cmake_minimum_required(VERSION 3.16)
project(hime_native_scintilla LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(PkgConfig REQUIRED)
pkg_check_modules(GTK3 REQUIRED IMPORTED_TARGET gtk+-3.0 gmodule-no-export-2.0)

set(SCINTILLA_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/scintilla" CACHE PATH "Scintilla source/build root")
set(LEXILLA_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/lexilla" CACHE PATH "Lexilla source/build root")
set(SCINTILLA_LIB "${SCINTILLA_ROOT}/bin/libscintilla.so")
set(LEXILLA_LIB "${LEXILLA_ROOT}/bin/liblexilla.so")

if(NOT EXISTS "${SCINTILLA_LIB}")
  message(FATAL_ERROR "Missing ${SCINTILLA_LIB}. Run scripts/fetch_scintilla.sh then scripts/build_deps.sh")
endif()
if(NOT EXISTS "${LEXILLA_LIB}")
  message(FATAL_ERROR "Missing ${LEXILLA_LIB}. Run scripts/fetch_scintilla.sh then scripts/build_deps.sh")
endif()

add_library(scintilla SHARED IMPORTED GLOBAL)
set_target_properties(scintilla PROPERTIES
  IMPORTED_LOCATION "${SCINTILLA_LIB}"
  INTERFACE_INCLUDE_DIRECTORIES "${SCINTILLA_ROOT}/include")

add_library(lexilla SHARED IMPORTED GLOBAL)
set_target_properties(lexilla PROPERTIES
  IMPORTED_LOCATION "${LEXILLA_LIB}"
  INTERFACE_INCLUDE_DIRECTORIES "${LEXILLA_ROOT}/include")

add_executable(hime-native-scintilla src/main.cpp)
target_compile_definitions(hime-native-scintilla PRIVATE GTK)
target_link_libraries(hime-native-scintilla PRIVATE scintilla lexilla PkgConfig::GTK3 dl)
target_include_directories(hime-native-scintilla PRIVATE
  "${SCINTILLA_ROOT}/include"
  "${LEXILLA_ROOT}/include")
set_target_properties(hime-native-scintilla PROPERTIES
  BUILD_RPATH "${SCINTILLA_ROOT}/bin;${LEXILLA_ROOT}/bin"
  INSTALL_RPATH "${SCINTILLA_ROOT}/bin;${LEXILLA_ROOT}/bin")
