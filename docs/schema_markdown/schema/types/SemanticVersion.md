### Type - Semantic Version

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/SemanticVersion.schema.json`

**Description:** _A version number as Semantic Versioning 2.0.0 defines it (https://semver.org/spec/v2.0.0.html), such as 1.0.0 or 2.1.0-beta+1: no leading zeros in a number and no empty identifiers_

**Data Type:** `Primitive`

**Value:** `STRING` - _Must Match Regex Pattern: `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(\.(0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(\+[0-9a-zA-Z-]+(\.[0-9a-zA-Z-]+)*)?$`_

**Source Code:** [schema/types/SemanticVersion](../../../../schema/types/SemanticVersion.schema.json)

Copyright © 2026 Open Cap Table Coalition.
