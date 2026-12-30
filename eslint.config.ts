import ts from "typescript-eslint";
import { AST_NODE_TYPES, type TSESLint } from "@typescript-eslint/utils";
const requireParsedJson: TSESLint.RuleModule<"parse", []> = {
  defaultOptions: [],
  meta: {
    type: "problem",
    schema: [],
    messages: {
      parse: "外部 JSON は unknown として受けてスキーマで検証してください。",
    },
  },
  create(context) {
    return {
      AwaitExpression(node) {
        const call = node.argument;
        if (
          call.type !== AST_NODE_TYPES.CallExpression ||
          call.callee.type !== AST_NODE_TYPES.MemberExpression ||
          call.callee.property.type !== AST_NODE_TYPES.Identifier ||
          call.callee.property.name !== "json"
        )
          return;
        const declaration = node.parent;
        if (
          declaration.type === AST_NODE_TYPES.VariableDeclarator &&
          declaration.id.typeAnnotation?.typeAnnotation.type ===
            AST_NODE_TYPES.TSUnknownKeyword
        )
          return;
        context.report({ node, messageId: "parse" });
      },
    };
  },
};
export default [
  {
    ignores: [
      "**/dist/**",
      "**/storybook-static/**",
      ".wrangler/**",
      "infra/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  ...ts.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ["**/*.ts", "**/*.tsx"],
  })),
  {
    files: ["**/*.ts", "**/*.tsx"],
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
] satisfies TSESLint.FlatConfig.ConfigArray;
