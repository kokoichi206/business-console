import ts from "typescript-eslint";
const requireParsedJson = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      parse: "外部 JSON は unknown として受けてスキーマで検証してください。",
    },
  },
  create(context) {
    return {
      "AwaitExpression[argument.callee.property.name='json']"(node) {
        const declaration = node.parent;
        if (
          declaration.type === "VariableDeclarator" &&
          declaration.id.typeAnnotation?.typeAnnotation.type ===
            "TSUnknownKeyword"
        )
          return;
        context.report({ node, messageId: "parse" });
      },
    };
  },
};
export default ts.config(
  {
    ignores: [
      "**/dist/**",
      ".wrangler/**",
      "infra/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [ts.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    plugins: {
      console: { rules: { "require-parsed-json": requireParsedJson } },
    },
    rules: {
      "console/require-parsed-json": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
    },
  },
);
