export default {
  links: [
    { href: "/chat", icon: "chat" },
    { href: "https://x.com/primate_run", icon: "x" },
    { href: "https://github.com/primate-run/primate", icon: "github" },
  ],
  navbar: [
    { label: "Docs", link: "/docs" },
    { label: "API", link: "/api" },
    { label: "Guides", link: "/guides" },
    { label: "Blog", link: "/blog" },
  ],
  apiSidebar: [
    {
      items: [
        {
          href: "/",
          title: "Overview",
        },
        {
          href: "/app",
          title: "App",
        },
        {
          href: "/module",
          title: "Module",
        },
        {
          href: "/route",
          title: "Route",
        },
        {
          href: "/request",
          title: "Request",
        },
        {
          href: "/response",
          title: "Response",
        },
        {
          href: "/session",
          title: "Session",
        },
        {
          href: "/i18n",
          title: "I18N",
        },
        {
          href: "/store",
          title: "Store",
        },
        {
          href: "/db",
          title: "Database",
        },
        {
          href: "/navigate",
          title: "Navigate",
        },
        {
          href: "/events",
          title: "Events",
        },
        {
          href: "/test",
          title: "Test Application",
        },
      ],
      title: "API",
    },
    {
      items: [
        { href: "/changelog", title: "Primate" },
        { href: "/changelog/core", title: "Core" },
        { href: "/changelog/pema", title: "Pema" },
      ],
      title: "Changelogs",
    },
  ],
  sidebar: [
    {
      items: [
        {
          href: "/",
          title: "What is Primate?",
        },
        {
          href: "/quickstart",
          title: "Quickstart",
        },
        {
          href: "/project-structure",
          title: "Project Structure",
        },
        {
          href: "/configuration",
          title: "Configuration",
        },
      ],
      title: "Intro",
    },
    {
      items: [
        {
          href: "/routing",
          title: "Routing",
        },
        {
          href: "/requests",
          title: "Requests",
        },
        {
          href: "/responses",
          title: "Responses",
        },
        {
          href: "/views",
          title: "Views",
        },
        {
          href: "/application",
          title: "Application",
        },
        {
          href: "/validation",
          title: "Validation",
        },
        {
          href: "/sessions",
          title: "Sessions",
        },
        {
          href: "/stores",
          title: "Stores",
        },
        {
          href: "/i18n",
          title: "I18N",
        },
        {
          href: "/modules",
          title: "Modules",
        },
        {
          href: "/building",
          title: "Building",
        },
        {
          href: "/testing",
          title: "Testing",
        },
      ],
      title: "Framework",
    },
    {
      items: [{
        href: "/frontend",
        title: "Intro",
      }, {
        href: "/navigation",
        title: "Navigation",
      }].concat(...[
        "Angular",
        "Eta",
        "Handlebars",
        "HTMX",
        "Markdown",
        "Marko",
        "React",
        "Solid",
        "Svelte",
        "Voby",
        "Vue",
      ].toSorted().map(title => ({
        href: `/${title.replaceAll(" ", "-").toLowerCase()}`,
        title,
      }))),
      title: "Frontends",
    },
    {
      items: [{
        href: "/backend",
        title: "Intro",
      }].concat(...[
        "Go",
        "Python",
        "Ruby",
      ].toSorted().map(title => ({
        href: `/${title.replaceAll(" ", "-").toLowerCase()}`,
        title,
      }))),
      title: "Backends",
    },
    {
      items: [{
        href: "/database",
        title: "Intro",
      }].concat(...[
        "MongoDB",
        "MySQL",
        "JSONDB",
        "Oracle",
        "PostgreSQL",
        "SQLite",
      ].toSorted().map(title => ({
        href: `/${title.replaceAll(" ", "-").toLowerCase()}`,
        title,
      }))),
      title: "Databases",
    },
    {
      href: "/pema",
      items: [
        { href: "/pema", title: "Intro" },
        { href: "/pema/schemas", title: "Schemas" },
        { href: "/pema/strings", title: "Strings" },
        { href: "/pema/numbers", title: "Numbers and enums" },
        { href: "/pema/values", title: "Built-in values" },
        { href: "/pema/objects", title: "Objects" },
        { href: "/pema/collections", title: "Collections" },
        { href: "/pema/composition", title: "Composition" },
        { href: "/pema/errors", title: "Errors" },
        { href: "/pema/stores", title: "Stores" },
      ],
      title: "Pema",
    },
  ],
};
