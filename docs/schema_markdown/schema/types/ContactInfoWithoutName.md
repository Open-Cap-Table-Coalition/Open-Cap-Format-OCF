### Type - Contact Info Without Name

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/ContactInfoWithoutName.schema.json`

_Type representation of the contact info for an individual stakeholder_

**Data Type:** `OCF TYPE`

**Properties:**

| Property      | Type                                 | Description                           | Required |
| ------------- | ------------------------------------ | ------------------------------------- | -------- |
| phone_numbers | [ [schema/types/Phone](./Phone.md) ] | Phone numbers to reach the contact at | -        |
| emails        | [ [schema/types/Email](./Email.md) ] | Emails to reach the contact at        | -        |

**Rules:**

- At least one of:
    - `phone_numbers` is present
    - `emails` is present

**Source Code:** [schema/types/ContactInfoWithoutName](../../../../schema/types/ContactInfoWithoutName.schema.json)

Copyright © 2026 Open Cap Table Coalition.
