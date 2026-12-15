#if __ENVIRONMENT_OS_VERSION_MIN_REQUIRED__ != EXPECTED_MINIMUM_VERSION
#error "Built for the wrong minimum version"
#endif

int
check(void) {
  return __ENVIRONMENT_OS_VERSION_MIN_REQUIRED__;
}
