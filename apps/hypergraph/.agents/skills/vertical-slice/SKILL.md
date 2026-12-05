---
name: vertical-slice
description: >
  The order of a whole feature in this project: from the domain entity to the entrypoint and
  the tests. Use it when you add a feature end to end, a new resource, a new endpoint or a new
  scenario — and whenever it is unclear which layer to start from and in what order to go.
---

# A vertical slice

The order is strict: every step builds on the result of the one before.

Before a file of any layer, read its rules in `.agents/rules/<layer>.md` — what may go there is
their decision.

## 1. Domain

Entities in `domain/entities/`, values in `domain/value_objects/`, enumerations and constants in
`domain/constants/`, rules over several entities in `domain/services/`, errors in
`domain/exceptions.py`.

## 2. Application

Input and output DTOs (`dto/`), ports (`interfaces/`), the use case (`use_cases/`).

- the input is a dedicated `@dto` per use case, never a primitive and never None;
- a port that needs state inside the process declares `scope = "app"`;
- business logic goes into the domain; a use case only orchestrates.

## 3. Infrastructure

Port implementations. Their parameters are a `BaseSettings` of their own with its own
`env_prefix`, arriving in `__init__`.

## 4. Composition

Entrypoint settings live in `composition/settings.py`; custom DI providers live in
`composition/bootstrap/` beside the existing providers. Adapter settings stay with their implementation.

Register the port implementations and their settings.

## 5. Tests

Which test goes where is in the `.agents/rules/tests.md`. A new test must fail without the
change it covers.

## The check

At the end — the `green` skill: `.agents/skills/green/SKILL.md`.
