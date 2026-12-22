import { version, sha } from './version.js'

// The build also runs this file to print the default prompt and command into the page.
const origin = globalThis.location?.origin ?? 'https://sharingmd.com'
const url = origin + '/downloads/sharingmd-' + version + '.tgz'
export const setup = {
  local:
    'Install SharingMD on this computer and set up Claude Code and Codex to share memories, skills, and MCP servers.',
  server:
    'Install SharingMD on my Linux server and set up a private Git repository to sync my library over SSH.',
  both: 'Set up SharingMD on this computer and my Linux server. Connect the two libraries with Git over SSH.',
}

export function instructions(mode) {
  const local = mode === 'local'
  const both = mode === 'both'
  return [
    setup[mode],
    local
      ? 'Work only on this machine. Do not configure a remote.'
      : both
        ? 'Identify the local machine. Ask for the SSH destination if unknown. Use only authorized access. If the other machine is unreachable, give me the remaining commands to run there.'
        : 'Confirm that this session is on the intended server. Otherwise, ask for the SSH destination and use only authorized access.',
    'On each machine, check for Node.js >= 22.16, npm, and Git >= 2.30. Use my account without sudo. Preserve any working SharingMD installation and check its version before upgrading.',
    'Download ' +
      url +
      ' to a temporary file. Verify the expected SHA-256 digest ' +
      sha +
      ' with shasum -a 256 or sha256sum. Stop on mismatch. Install the verified file with npm install --global --prefix "$HOME/.local" --ignore-scripts <file.tgz>. Use export PATH="$HOME/.local/bin:$PATH". Preserve existing shell profile entries.',
    'Run sharingmd status, sharingmd discover, and sharingmd servers. Identify installed agents. Show only item names so I can choose what to import. Use sharingmd import <claude|codex> <id> for skills and sharingmd import-mcp <claude|codex> <id> --dry-run before importing an MCP server without the flag. Preserve existing settings and data. Review scripts and arguments locally. Never copy credentials, tokens, or chat histories.',
    !local &&
      'Use a dedicated private Git remote on the server. Check any existing remote first. If needed, create one only in a new directory with umask 077 and git init --bare -b main "$HOME/sharingmd.git". Never publish or overwrite data. Confirm the destination and items with me before the first push. Run sharingmd sync "$HOME/sharingmd.git" if that is the remote you created.',
    both &&
      'Locally, run sharingmd sync user@host:sharingmd.git with the confirmed username and host. Repeat sharingmd sync on the server. Keep both versions on conflict. Never force push.',
    'On each device, run sharingmd apply <claude|codex> --dry-run for each installed agent. Show the changes and ask for confirmation before applying without --dry-run. Verify with sharingmd status. Keep safeguards enabled and active sessions running.',
    local
      ? 'Show how to open the local dashboard with sharingmd app. The online library at sharingmd.com/portal is separate. Explain how to import reviewed files without automatic uploads.'
      : 'Keep the dashboard on loopback. Explain how to run sharingmd web and forward the port with ssh -N -L 4317:127.0.0.1:4317 user@host. Explain how to run sharingmd sync manually on the source and then the destination.',
    'Never paste the private terminal link into chat. List any unfinished steps and explain how to restart the agents and test sharing a sample note.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

const install = 'npm install --global --prefix "$HOME/.local" --ignore-scripts ' + url
export const installCommand = install + ' && export PATH="$HOME/.local/bin:$PATH" && sharingmd status'
export const installAndOpen = install + ' && "$HOME/.local/bin/sharingmd" app'
