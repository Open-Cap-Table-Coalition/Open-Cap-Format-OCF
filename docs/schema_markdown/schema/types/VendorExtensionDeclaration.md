### Type - Vendor Extension Declaration

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/VendorExtensionDeclaration.schema.json`

_Declares a vendor extension used in this package: its id and the version of its schema_

**Data Type:** `OCF TYPE`

**Properties:**

| Property | Type                                                 | Description                                                                                                 | Required   |
| -------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| id       | `STRING`                                             | Vendor extension identifier: com, the vendor's name and one or more dotted names, such as com.example.notes | `REQUIRED` |
| version  | [schema/types/SemanticVersion](./SemanticVersion.md) | Version of the vendor extension's schema                                                                    | `REQUIRED` |

**Source Code:** [schema/types/VendorExtensionDeclaration](../../../../schema/types/VendorExtensionDeclaration.schema.json)

Copyright © 2026 Open Cap Table Coalition.
