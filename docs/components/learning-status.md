# Learning Status Card

`LearningStatusCard` displays the current number of active learners and online
users. The component is presentation-only; callers provide all copy and data
through props.

## Runtime configuration

Administrators edit the values in `/admin/settings`, under **General > Learning
Status**. The values are stored in the existing `config` table:

- `learning_active_count`: current active learners
- `learning_online_count`: current online users

Both keys are public display values exposed by `/api/config/public`. Invalid,
negative, and decimal values are normalized to non-negative integers by the
component. The displayed learning share is capped at 100%.

The homepage renders the configured values in `LearningStatusSection`, directly
after the hero and before the ecosystem marquee. That block owns the public
configuration query and homepage copy; `LearningStatusCard` remains
presentation-only.

Use `/dev/learning-status` to preview the saved values and test local overrides
without writing them back to the database.
