import eslint from "apekit/lint";

const route_pages = [
  "apps/*/routes/*.tsx",
  "apps/*/routes/*/*.tsx",
  "apps/*/routes/*/*/*.tsx",
  "apps/*/routes/*/*/*/*.tsx",
];

export default [
  {
    ignores: [
      "apps/*/build/**",
      "apps/website/snippets/**",
      "packages/go/src/private/vendored/**",
      "packages/*/lib/**",
    ],
  },
  ...eslint(import.meta.dirname),
  {
    files: ["apps/*/routes/**/*.tsx"],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: route_pages,
        },
      },
    },
  },
  {
    files: [
      "packages/marko/scripts/compile-tags.js",
      "packages/marko/scripts/test-tags.js",
    ],
    languageOptions: {
      parserOptions: {
        project: ["packages/marko/tsconfig.scripts.json"],
        projectService: false,
      },
    },
  },
  {
    files: [
      "apps/**/*.{js,mjs,ts,tsx}",
      "packages/**/*.{js,mjs,ts,tsx}",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.object.name='Array'][callee.property.name='isArray']",
          message: "Use is.array() from @rcompat/is.",
        },
        {
          selector: "BinaryExpression > Identifier[name='undefined']",
          message: "Use is.undefined() or is.defined() from @rcompat/is.",
        },
        {
          selector: "BinaryExpression > Literal[value=null]",
          message: "Use is.null() or is.nullish() from @rcompat/is.",
        },
        {
          selector: "BinaryExpression > UnaryExpression[operator='typeof']",
          message: "Use the equivalent @rcompat/is predicate.",
        },
        {
          selector: "BinaryExpression[operator='instanceof'][right.name=/^(ArrayBuffer|Blob|Date|Error|File|Map|Promise|RegExp|Request|Response|Set|URL|Uint8Array)$/]",
          message: "Use the equivalent @rcompat/is predicate.",
        },
        {
          selector: "CallExpression[callee.object.name='Number'][callee.property.name=/^(isFinite|isInteger|isNaN|isSafeInteger)$/]",
          message: "Use the equivalent @rcompat/is predicate.",
        },
      ],
    },
  },
];
