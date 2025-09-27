#!/bin/bash
sops -d --input-type dotenv --output-type dotenv secrets/.env.enc > secrets/.env
if [ "$1" == "--dry" ]; then
  # ./decrypt.sh --dry
  echo "--dry option does not update .env file."
  exit 0;
fi
cp -v secrets/.env ../.env
