# Two-step sign-in for Partners and Managers

Partners and Managers can sign in with their password and a 6-digit code from an authenticator app. Other staff keep password sign-in.

## Turning it on

Releasing the code changes nothing by itself.

1. A Partner opens **Staff & access → Access & rights → Two-step sign-in**, selects **Set up now**, and saves the recovery codes.
2. The same Partner selects **Require it for Partners and Managers**. The server refuses this until that Partner's own phone has been confirmed.
3. Each Manager sets up a phone at their next sign-in. People already signed in can finish, for up to 12 hours.

Anyone who has set up a phone is always asked for a code, whether or not it is required.

## Lost phone

| Situation | What to do |
| --- | --- |
| Has a recovery code | Sign in, choose **I don’t have my phone**, enter a code, set up the new phone. |
| Manager, no codes | A Partner confirms who is asking, then uses **Reset lost phone**. |
| Only Partner, no codes | The Supabase project owner removes that user's authenticator factor in the Supabase dashboard. Keep recovery codes away from the phone so this is never needed. |

A password reset link or Partner email recovery changes the password only. The code is still asked for.

## How it is enforced

- Supabase Auth stores the authenticator secret and checks codes. TOTP must be enabled in the project's Auth settings (the Supabase default).
- `pilot_sessions.second_factor` is `Not needed`, `Pending` or `Passed`. `erp_private.actor()` returns nobody for a `Pending` session, so every record rule refuses it, not only the screens.
- Code attempts are limited to 10 per person in 15 minutes. Recovery codes are stored as fingerprints and work once.
- Enrolment, recovery, resets and changes to the requirement are written to the audit log, without codes.

## Staging

Leave the requirement off and the fictional UAT accounts without a phone. The hosted UAT signs in with passwords only, so either change would stop it.
