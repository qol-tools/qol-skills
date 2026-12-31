#!/usr/bin/env node
import logging from "../bin/check-qol-logging.cjs";
import { runGuards } from "./_kit/guards.mjs";
import { decide as trustDenial } from "./qac-trust-guard.mjs";

runGuards([
  logging.answer,
  (payload) => JSON.parse(trustDenial(payload) ?? "null"),
]);
