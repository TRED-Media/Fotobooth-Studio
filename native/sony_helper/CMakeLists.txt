# fb_sony_helper — cầu nối Sony Camera Remote SDK (C++) cho Fotobooth Studio bridge (Python).
# Build trên Windows 10/11 x64 với Visual Studio 2022 + CMake >= 3.21:
#   cmake -S . -B build -G "Visual Studio 17 2022" -A x64 -DCRSDK_DIR="C:/SDK/CrSDK/SimpleCli"
#   cmake --build build --config Release
# CRSDK_DIR là thư mục SimpleCli (hoặc RemoteCli) giải nén từ CrSDK_v2.02.00_..._Win64.zip:
#   ${CRSDK_DIR}/app/CRSDK/*.h  và  ${CRSDK_DIR}/external/crsdk/{Cr_Core.lib,*.dll,CrAdapter/}
cmake_minimum_required(VERSION 3.21)
project(fb_sony_helper LANGUAGES CXX)

set(CRSDK_DIR "" CACHE PATH "Thư mục SimpleCli của Sony Camera Remote SDK")
if(NOT EXISTS "${CRSDK_DIR}/app/CRSDK/CameraRemote_SDK.h")
  message(FATAL_ERROR "Không thấy ${CRSDK_DIR}/app/CRSDK/CameraRemote_SDK.h — đặt -DCRSDK_DIR=<.../SimpleCli>")
endif()

set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
add_executable(fb_sony_helper main.cpp)
set_target_properties(fb_sony_helper PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED YES)
target_include_directories(fb_sony_helper PRIVATE "${CRSDK_DIR}/app/CRSDK")
find_library(CR_CORE Cr_Core HINTS "${CRSDK_DIR}/external/crsdk" REQUIRED)
target_link_libraries(fb_sony_helper PRIVATE ${CR_CORE})
if(WIN32)
  target_compile_definitions(fb_sony_helper PRIVATE UNICODE _UNICODE NOMINMAX)
endif()
# Chép DLL của SDK cạnh file exe (SDK yêu cầu thư mục CrAdapter nằm cạnh Cr_Core.dll)
add_custom_command(TARGET fb_sony_helper POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CRSDK_DIR}/external/crsdk" "$<TARGET_FILE_DIR:fb_sony_helper>")
