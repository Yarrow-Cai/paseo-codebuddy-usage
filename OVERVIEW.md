# CodeBuddy Usage

Shows the credit balance of your CodeBuddy and WorkBuddy Code account in Paseo's usage list. The balance can be shown in the sidebar usage summary like other subscription windows and balances.

## How it works

The plugin reads the login store written by the CodeBuddy IDE extension on the daemon machine, then asks Tencent's billing service for the credit packages on that account. It reports the current cycle credit usage as a "Credits" percentage window (so Paseo shows used/remaining percentages and a progress bar) and a balance named "Credits used" with used, remaining and limit, and lists each active package with its remaining and total credits and cycle end date. Cloud-service resource points (unit `point`) are not credits and are left out of the balance.

## Setup

You need a CodeBuddy account signed in on the daemon machine through the CodeBuddy IDE extension (or another client that writes the same login store). The default store is `Tencent-Cloud.coding-copilot.info` under `CodeBuddyExtension/Data/Public/auth/` in the platform's application data directory:

- macOS: `~/Library/Application Support/CodeBuddyExtension/Data/Public/auth/`
- Windows: `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\`
- Linux: `$XDG_DATA_HOME/CodeBuddyExtension/Data/Public/auth/`

No plugin settings are required. Two environment variables override defaults when needed:

- `CODEBUDDY_AUTH_STORE`: absolute path to a login store file.
- `CODEBUDDY_USAGE_API_BASE`: billing service base URL, for example `https://www.workbuddy.ai`. By default the plugin uses the domestic service for `.cn` logins and the international service for `.ai` logins.

The source refreshes only when you select Refresh in the usage list or run `paseo usage ls --refresh`. After refreshing, pin the "Credits used" balance in the usage settings to show it in the sidebar usage summary. Requires Paseo 0.21.3 or later. The plugin runs on the daemon only.

## Data and permissions

The plugin reads the access token and account id from the local login store. Account labels are reduced to the product name and account identity is hashed, so nicknames, phone numbers, and account ids are not shown in usage reports. It sends the token only to Tencent's billing service on workbuddy.cn or workbuddy.ai to request the account's credit packages. The token is never written to reports, logs, settings, or plugin inputs, and the plugin never refreshes or modifies the login store. When the token expires or is rejected, the usage card asks you to sign in through CodeBuddy again.

The balance comes from an undocumented billing endpoint used by the CodeBuddy web account page, so the endpoint or its response fields may change without notice. Credits are summed across all active packages in the current cycle. The plugin does not report per-session usage.
