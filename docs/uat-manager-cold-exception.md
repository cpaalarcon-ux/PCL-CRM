# Temporary Manager cold-load exception

The owner approved preparing a temporary ten-second cold-load limit for the
Manager's Audit and Firms views after staging measurements of 7.068 and 8.297
seconds exceeded the existing six-second limit on 23 December 2026.

The exception applies only to those two Manager cold-view measurements. Ten
seconds or longer remains a failure. Other roles, views, warm limits, security
checks, three consecutive five-role staging rounds and production approval are
unchanged. This is a release-test exception and does not fix the underlying
latency or bypass any other acceptance gate.

Review and remove the exception when the Audit and Firms app-separation and
performance work is complete and staging has been revalidated against the
six-second limit. Record the removal in the relevant reviewed change. Until
then, continue investigating repeated or unusually slow loads.
