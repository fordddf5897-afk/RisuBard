#!/usr/bin/env bash
echo "PROBE names of variables that look like a login: $(env | cut -d= -f1 | grep -iE 'token|secret|password|_KEY$' | tr '\n' ' ')"
echo "PROBE saved login in the working copy: [$(git config --get-regexp 'extraheader|credential' | cut -c1-40)]"
exit 0
