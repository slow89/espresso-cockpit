# Profile checks

Run the matching spec and title through [Drive](../SKILL.md#drive). Each journey starts at **Profiles** on `/workflows`. The seed names refer to [Bridge scenarios](../../../../tests/gateway/scenarios.ts).

| Change                             | Spec under tests/browser        | Title filter                            |
| ---------------------------------- | ------------------------------- | --------------------------------------- |
| [Browse and load](load.md)         | workflows.spec.ts               | selects a row without loading it        |
| [Duplicate and save](copy.md)      | profile-creation.spec.ts        | duplicates a Bundled Profile            |
| [Dial in a shot](dial-in.md)       | profile-dial-in.spec.ts         | edits the loaded copy from both entries |
| [Restore from History](restore.md) | profile-restore-version.spec.ts | deleting a Revision and restoring       |
