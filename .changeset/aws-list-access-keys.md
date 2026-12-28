---
'@open-iga/aws-sink': patch
---

Fix the `iam-user` `list` account action: a user with an active access key is enabled also without a login profile, and a user name that contains `@` is used as the email. The `Email` tag matches in any case. `AWS_USER_DISCOVERY_ROLE` now also needs `iam:ListAccessKeys`.
