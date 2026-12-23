import type { EditError } from '../../core/libraryEdit';

export function describeEdit(error: EditError | 'duplicate'): string {
  switch (error) {
    case 'empty-title': return 'The title cannot be empty.';
    case 'empty-artist': return 'The singer cannot be empty.';
    case 'not-found': return 'That song is no longer in the library.';
    case 'nothing-selected': return 'Select at least one song first.';
    case 'empty-name': return 'Give the list a name.';
    case 'duplicate-name': return 'A list with that name already exists.';
    case 'list-not-found': return 'That list is no longer in the library.';
    case 'duplicate': return 'That song is already in the library.';
  }
}
