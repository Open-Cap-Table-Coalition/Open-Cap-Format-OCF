import Schema from "../Schema.js";
import SchemaNode from "./SchemaNode.js";

export interface BackwardsCompatibleObjectSchemaNodeJson {
  $id: string;
  title: string;
  description: string;
  allOf: {
    $ref: string;
  }[];
  properties: {
    object_type: { const: string };
  };
}

/**
 * Represents a rename wrapper: a schema that keeps an old object_type valid
 * for the schema that replaced it. Its page links to that schema. Everything
 * else about a page comes from SchemaNode.
 */
export default class BackwardsCompatibleObjectSchemaNode extends SchemaNode {
  protected readonly replacementSchemaId: string;

  constructor(schema: Schema, json: BackwardsCompatibleObjectSchemaNodeJson) {
    super(schema, json);

    if (this.json && this.json.allOf && this.json.allOf.length > 0) {
      this.replacementSchemaId = this.json.allOf[0]["$ref"];
    } else {
      throw new Error(
        "BackwardsCompatibleObjectSchemaNode must have an allOf array with at least 1 elements."
      );
    }
  }

  type = () => this.schema.findSchemaNodeById(this.replacementSchemaId).type();

  protected allOf = (): SchemaNode[] => [];

  protected allOfMarkdown = (): string => "";

  protected supplementalMarkdowns = (): string[] => [];

  protected objectDataTypeDescriptionBlock = (): string => {
    let text_block = "**Data Type:** `";
    let object_type_field = (
      this.json as BackwardsCompatibleObjectSchemaNodeJson
    ).properties.object_type;
    text_block +=
      "OCF Object - " + object_type_field["const"].toUpperCase() + "`";
    return text_block;
  };

  relativeLinkToParent = () => {
    let parent = this.schema.findSchemaNodeById(this.replacementSchemaId);
    let path_to_parent = parent.relativePathToOutputDocumentation(
      this.outputFileAbsolutePath()
    );
    return `[${parent.shortId()}](${path_to_parent})`;
  };

  markdownOutput = () => `${this.markdownHeader()}

  **Description:** _${this.description()}_

  ${this.objectDataTypeDescriptionBlock()}

  **Compatibility Wrapper For:** ${this.relativeLinkToParent()}

  ${this.markdownFooter()}`;
}
