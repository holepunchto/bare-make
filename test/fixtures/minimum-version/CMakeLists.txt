cmake_minimum_required(VERSION 3.30)

project(minimum_version C)

add_library(check STATIC check.c)

target_compile_definitions(check PRIVATE EXPECTED_MINIMUM_VERSION=${EXPECTED_MINIMUM_VERSION})
