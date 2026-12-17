### Type - Profile Declaration

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/ProfileDeclaration.schema.json`

_Declares a coalition profile used in this package: its id and the version of its schema_

**Data Type:** `OCF TYPE`

**Properties:**

| Property | Type                                                 | Description                                                                                    | Required   |
| -------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------- |
| id       | `STRING`                                             | Coalition profile identifier: ocf followed by one or more dotted names, such as ocf.stock-hold | `REQUIRED` |
| version  | [schema/types/SemanticVersion](./SemanticVersion.md) | Version of the profile's schema                                                                | `REQUIRED` |

**Source Code:** [schema/types/ProfileDeclaration](../../../../schema/types/ProfileDeclaration.schema.json)

Copyright © 2026 Open Cap Table Coalition.
