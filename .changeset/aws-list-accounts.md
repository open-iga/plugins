---
'@open-iga/aws-sink': minor
---

- Add the `iam-user` `list` account action: one page of IAM users with ARN, email (`Email` tag, else `<user name>@AWS_EMAIL_DOMAIN`), enabled state and kind (`service` if `AWS_SERVICE_USER_PATTERNS`, default `^svc-;^/service/`, matches name or path); needs the new `AWS_USER_DISCOVERY_ROLE`.
- SDK: the account `list` output requires `kind` (`human` | `service`), and a config entry can have a `default` that the connector uses when the Host does not send the key.
