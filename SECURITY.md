# Security policy

## Reporting a vulnerability

Please do not put vulnerability details in a public issue.

1. On the repository's **Security** tab, choose **Report a vulnerability**, if that button is
   available.
2. Otherwise, open an issue that only asks for a private contact, with no details.

Include the affected version or commit, your Windows version, steps to reproduce, and the impact.
Never attach logs or recordings that contain text you typed.

This is a small project with no guaranteed response time.

## Supported versions

Only the current v4 development line (alpha) receives fixes. v3, preserved in `legacy/`, is not
maintained.

## In scope

- Key content being stored, logged or transmitted, or any network access by the app.
- The hook engine running without an explicit start, or continuing after stop or exit.
- Unintended or unconfirmed changes to the `Scancode Map` registry value, including loss of
  entries made by other tools.
- Crashes or memory-safety problems from a crafted configuration or imported file.
- Tauri command or web-view flaws that let content do more than the app's commands intend.
- Weaknesses in the build and release workflows.

## Out of scope

- Behaviour of games or anti-cheat systems, including bans.
- Requests to hide the app or its injected input, or to bypass restrictions in other software.
- Problems that require an attacker who already has administrator rights.
- The absence of code signing on development builds.
