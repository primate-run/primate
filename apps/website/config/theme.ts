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
        {
          href: "/config",
          title: "Configuration",
        },
        {
          href: "/module",
          title: "Module",
        },
        {
          href: "/app-facade",
          title: "App Facade",
        },
        {
          href: "/store",
          title: "Store",
        },
        {
          href: "/changelog",
          title: "Changelog",
        },
      ],
      title: "API",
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
        href: "/frontend/navigation",
        title: "Navigation",
      }].concat(...[
        "Angular",
        "Eta",
        "Handlebars",
        "HTML",
        "HTMX",
        "Markdown",
        "Marko",
        "React",
        "Solid",
        "Svelte",
        "Voby",
        "Vue",
        "Web Components",
      ].toSorted().map(title => ({
        href: `/frontend/${title.replaceAll(" ", "-").toLowerCase()}`,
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
        href: `/backend/${title.replaceAll(" ", "-").toLowerCase()}`,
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
        href: `/database/${title.replaceAll(" ", "-").toLowerCase()}`,
        title,
      }))),
      title: "Databases",
    },
    {
      href: "/platform",
      items: [
        {
          href: "/platform",
          title: "Intro",
        },
        {
          href: "/target/web",
          title: "Web",
        },
        {
          href: "/target/native",
          title: "Native",
        },
      ],
      title: "Platforms",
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
