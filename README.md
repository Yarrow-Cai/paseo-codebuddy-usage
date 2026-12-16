# CodeBuddy Usage for Paseo

A Paseo usage source plugin that shows your **CodeBuddy / WorkBuddy Code credits** in Paseo's usage list and sidebar, next to your other subscription usage.

## Features

- Reports your current cycle **credit usage** as a percentage window (with progress bar) plus a used / remaining / limit balance in Paseo's usage UI.
- Lists each active credit package with remaining / total credits and its cycle end date.
- Reads the login written by the CodeBuddy IDE extension automatically. No token to paste.
- Never writes to the login store and never refreshes tokens itself.
- Refreshes only on request (manual), so it makes no background network calls.
- Shows clear expired / rejected states when the CodeBuddy login is no longer valid.
- Keeps reports anonymous: no nickname, phone number, or raw account id.

## Requirements

- Paseo 0.21.3 or later (daemon side)
- A CodeBuddy account signed in on the daemon machine via the CodeBuddy IDE extension (or any client that writes the same login store)
- macOS, Windows, or Linux

The plugin looks for `Tencent-Cloud.coding-copilot.info` in the CodeBuddy extension data directory:

- macOS: `~/Library/Application Support/CodeBuddyExtension/Data/Public/auth/`
- Windows: `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\`
- Linux: `$XDG_DATA_HOME/CodeBuddyExtension/Data/Public/auth/`

## Install

From a local checkout:

```bash
paseo plugin install /absolute/path/to/paseo-codebuddy-usage
```

From GitHub:

```bash
paseo plugin install github:Yarrow-Cai/paseo-codebuddy-usage --ref main
```

Then open the usage list in Paseo and select Refresh (the plugin never fetches automatically), or run `paseo usage ls --refresh`. Paseo shows balances in the usage list by default; to show the balance in the left sidebar usage summary, pin "Credits used" once from the usage settings.

## Configuration

No plugin settings are required. Optional environment variables for the daemon process:

| Variable | Purpose | Default |
| --- | --- | --- |
| `CODEBUDDY_AUTH_STORE` | Absolute path to a CodeBuddy login store file | Platform CodeBuddy extension auth path |
| `CODEBUDDY_USAGE_API_BASE` | Billing service base URL | `https://www.workbuddy.cn`, or `https://www.workbuddy.ai` for `.ai` logins |

## How it works

1. Discovery reads the local CodeBuddy login store and registers the signed-in account.
2. Fetch re-reads the store, checks token expiry, then queries the CodeBuddy billing service for the account's active credit packages.
3. The report sums current-cycle credits across active packages, exposes used / remaining / limit as a balance (which gives Paseo its progress bar), and adds one detail row per package. Cloud-service resource points (unit `point`) are excluded from the credit balance.

The plugin only reads the login store. Token refresh stays with the CodeBuddy client, so the plugin cannot sign you out of CodeBuddy. Tokens are sent only to Tencent's billing service and are never logged, uploaded, or stored by the plugin. Reports contain only credit numbers and package names; nicknames, phone numbers, and raw account ids are never reported.

The credit data comes from an undocumented billing endpoint used by the CodeBuddy web account page and may change without notice.

## Development

```bash
npm install
npm run typecheck
paseo plugin install /absolute/path/to/paseo-codebuddy-usage
paseo plugin ls
paseo plugin logs paseo-codebuddy-usage
```

After source edits:

```bash
paseo plugin reload paseo-codebuddy-usage
```

## License

MIT
