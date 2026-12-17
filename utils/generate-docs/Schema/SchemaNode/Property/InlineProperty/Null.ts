import SchemaNode from "../../SchemaNode.js";
import InlineProperty from "./InlineProperty.js";
import Schema from "../SchemaLookupInterface";

export interface NullJson {
  description: string;
  type: "null";
}

export default class NullProperty extends InlineProperty {
  protected readonly json: NullJson;

  constructor(schema: Schema, json: NullJson, idOverride?: string) {
    super(schema, json, idOverride);
    this.json = json;
  }

  markdownTableType = () => {
    const description = this.description();
    return description ? `\`NULL\` _(${description})_` : "`NULL`";
  };
}
