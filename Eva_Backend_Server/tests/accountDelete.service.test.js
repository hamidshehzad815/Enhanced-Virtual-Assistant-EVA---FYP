jest.mock("../config/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

jest.mock("../services/cloudinary.service", () => ({
  deleteProfilePicture: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/chat.service", () => ({
  softDeleteMessagesForSessions: jest.fn().mockResolvedValue(undefined),
}));

const mockDistinct = jest.fn();
const mockUpdateMany = jest.fn().mockResolvedValue({ modifiedCount: 1 });
const mockUpdateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
const mockDeleteMany = jest.fn().mockResolvedValue({ deletedCount: 1 });
const mockFind = jest.fn();

jest.mock("../models", () => ({
  User: { updateOne: (...args) => mockUpdateOne(...args) },
  UserSetting: { updateOne: (...args) => mockUpdateOne(...args) },
  LearningGoal: {
    find: (...args) => mockFind(...args),
    updateMany: (...args) => mockUpdateMany(...args),
  },
  RoadmapTopic: { updateMany: (...args) => mockUpdateMany(...args) },
  Task: { updateMany: (...args) => mockUpdateMany(...args) },
  ChatSession: {
    find: (...args) => mockFind(...args),
    updateMany: (...args) => mockUpdateMany(...args),
  },
  Friend: { deleteMany: (...args) => mockDeleteMany(...args) },
  Integration: { updateMany: (...args) => mockUpdateMany(...args) },
}));

const { deleteProfilePicture } = require("../services/cloudinary.service");
const { softDeleteMessagesForSessions } = require("../services/chat.service");
const {
  softDeleteUserAccount,
  buildDeletedIdentity,
} = require("../services/accountDelete.service");

const USER_ID = "507f1f77bcf86cd799439011";

describe("accountDelete.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFind.mockReturnValue({ distinct: mockDistinct });
    mockDistinct.mockResolvedValue([]);
    mockUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  test("buildDeletedIdentity returns unpredictable placeholders that fit the User model", () => {
    const first = buildDeletedIdentity();
    const second = buildDeletedIdentity();

    expect(first.name).toBe("Deleted User");
    expect(first.username).toMatch(/^del_[0-9a-f]{26}$/); // 30 chars, the model maximum
    expect(first.email).toBe(`${first.username}@deleted.eva`);
    expect(second.username).not.toBe(first.username);
  });

  test("another account cannot block deletion by claiming the placeholder first", async () => {
    // email and username are unique in the database. Simulate someone who has
    // registered the values that can be worked out from the victim's id.
    const taken = [`del_${USER_ID}`, `del_${USER_ID}@deleted.eva`];
    mockUpdateOne.mockImplementation(async (filter, update) => {
      const set = update.$set || {};
      if (taken.includes(set.username) || taken.includes(set.email)) {
        throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
      }
      return { modifiedCount: 1 };
    });

    await expect(softDeleteUserAccount({ _id: USER_ID })).resolves.toBeUndefined();
  });

  test("soft-deletes user and clears avatar when present", async () => {
    mockDistinct.mockResolvedValueOnce(["goal1"]).mockResolvedValueOnce(["sess1"]);

    const user = {
      _id: USER_ID,
      profile_picture_public_id: "eva/profile-pictures/old",
    };

    await softDeleteUserAccount(user);

    expect(deleteProfilePicture).toHaveBeenCalledWith("eva/profile-pictures/old");
    expect(mockDeleteMany).toHaveBeenCalledWith({
      $or: [{ requester_id: USER_ID }, { recipient_id: USER_ID }],
    });
    expect(softDeleteMessagesForSessions).toHaveBeenCalledWith(["sess1"]);
    expect(mockUpdateOne).toHaveBeenCalledWith(
      { _id: USER_ID },
      expect.objectContaining({
        $set: expect.objectContaining({
          email: expect.stringMatching(/^del_[0-9a-f]{26}@deleted\.eva$/),
          is_active: false,
        }),
        $unset: { password_hash: "" },
      }),
    );
  });

  test("skips avatar delete when no public id", async () => {
    await softDeleteUserAccount({
      _id: USER_ID,
      profile_picture_public_id: null,
    });

    expect(deleteProfilePicture).not.toHaveBeenCalled();
    expect(mockUpdateOne).toHaveBeenCalled();
  });
});
