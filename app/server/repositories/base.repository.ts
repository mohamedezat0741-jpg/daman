import { db } from '../db/database.js';

export abstract class BaseRepository {
  protected readonly db = db;
}
