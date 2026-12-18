# Source backups

GitHub stores committed and pushed source history. It does not back up uncommitted edits.

Run `node scripts/backup-source.mjs <backup-directory>` to snapshot tracked source files, including uncommitted changes, plus a Git history bundle. Every copied file and the history bundle are verified before `latest.json` is written. An unchanged working tree creates no duplicate snapshot. Deleted tracked files are recorded in the manifest. The script never deletes older backups.

On this development host, the **Relay Source Backup** scheduled task runs every five minutes and stores snapshots under `D:\Relay\Backups\Source`. This is a local backup, not an off-machine disaster-recovery copy. GitHub remains the off-machine copy of pushed commits.

Untracked/ignored files, credentials, downloads and runtime databases are excluded. Add new application source files to Git before relying on this backup. A source snapshot can be restored into a separate folder using `working-tree`; `history.bundle` can be cloned into a new repository. Do not restore over live runtime data.
