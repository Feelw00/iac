#!/bin/bash
sops -e --input-type dotenv secrets/.env > secrets/.env.enc
