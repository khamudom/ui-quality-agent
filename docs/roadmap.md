# Roadmap

The first release covers local Chromium audits and report-based engineering review. The following work is planned for subsequent releases.

1. Add approved visual baselines and comparison workflows after defining review and update permissions.
2. Broaden read-only interaction scenario coverage and test application theme adapters in real consumer previews.
3. Add cross-browser coverage and accessibility workflows with evidence from actual assistive technology.
4. Explore historical reports and other integrations once the report schema stabilizes.

To prepare a future release, run CI, inspect `npm pack --dry-run`, and test a tarball install from an empty consumer project. Review licenses and artifact contents before configuring npm Trusted Publishing. Keep repository creation and publication as explicit maintainer actions. CI runs verification only.
