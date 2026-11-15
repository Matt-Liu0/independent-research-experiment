// Deletes study data from Firebase once it has been exported to the Colgate Google Drive folder.
//
//   npm run purge                                   # dry run: lists what would be deleted
//   npm run purge -- --pilot                        # dry run, pilot collections (pilot_*) only
//   npm run purge -- --confirm <project-id>         # deletes every collection and every Auth user
//   npm run purge -- --pilot --confirm <project-id> # deletes the pilot collections only
//
// Run `npm run export` first and check the export in Drive: this cannot be undone.
// Needs admin access, like the export: GOOGLE_APPLICATION_CREDENTIALS set to the service-account key.
// --pilot leaves Auth users alone, because sign-ins are anonymous and can't be told apart by part.
import { pathToFileURL } from 'node:url'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

export function collectionsToPurge(names: string[], pilotOnly: boolean): string[] {
  return names.filter((n) => !pilotOnly || n.startsWith('pilot_')).sort()
}

async function allUids(): Promise<string[]> {
  const uids: string[] = []
  let pageToken: string | undefined
  do {
    const page = await getAuth().listUsers(1000, pageToken)
    uids.push(...page.users.map((u) => u.uid))
    pageToken = page.pageToken
  } while (pageToken)
  return uids
}

async function main() {
  const args = process.argv.slice(2)
  const pilot = args.includes('--pilot')
  const confirmIndex = args.indexOf('--confirm')
  const confirm = confirmIndex >= 0 ? args[confirmIndex + 1] : undefined
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.VITE_FIREBASE_PROJECT_ID ?? 'demo-bramble'

  initializeApp({ projectId })
  const db = getFirestore()
  const names = collectionsToPurge((await db.listCollections()).map((c) => c.id), pilot)
  const counts = await Promise.all(names.map(async (n) => (await db.collection(n).count().get()).data().count))
  const uids = pilot ? [] : await allUids()

  console.log(`Project ${projectId}: ${names.length} collections${pilot ? ' (pilot only)' : ''}`)
  names.forEach((n, i) => console.log(`  ${n}: ${counts[i]} documents (plus their events)`))
  if (!pilot) console.log(`  Auth users: ${uids.length}`)

  if (confirm !== projectId) {
    console.log(`\nDry run: nothing deleted. To delete, run again with --confirm ${projectId}`)
    return
  }
  for (const n of names) {
    await db.recursiveDelete(db.collection(n))
    console.log(`Deleted ${n}`)
  }
  for (let i = 0; i < uids.length; i += 1000) await getAuth().deleteUsers(uids.slice(i, i + 1000))
  if (!pilot) console.log(`Deleted ${uids.length} Auth users`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
